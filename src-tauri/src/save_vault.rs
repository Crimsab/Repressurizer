//! Only the native picker grants access. Opt-in grants live in private app data,
//! scoped by account, game, canonical path and directory identity. The WebView
//! can request a session, but cannot supply a path or a snapshot destination.
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashSet},
    fs::{self, File, Metadata, OpenOptions},
    io::{self, Read, Write},
    path::{Component, Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use uuid::Uuid;

const MAX_BYTES: u64 = 64 * 1024 * 1024;
const MAX_FILES: usize = 1024;
const MAX_DEPTH: usize = 12;
const MAX_HISTORY: usize = 100;
const MAX_HEADER: usize = 2 * 1024 * 1024;

const MAX_GAMES: usize = 32;
const MAX_AUTOS: usize = 10;
const AUTO_BYTES: u64 = 256 * 1024 * 1024;
const INTERVAL_MS: u64 = 300_000;
const STABLE: Duration = Duration::from_secs(30);

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

type Files = BTreeMap<String, Vec<u8>>;
type Result<T> = io::Result<T>;

fn fail(code: &'static str) -> io::Error {
    io::Error::other(code)
}

fn digest(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn validate_name(name: &str) -> Result<()> {
    if name.len() > 1024
        || name.split('/').count() > MAX_DEPTH
        || name.split('/').any(|part| {
            part.is_empty()
                || part.ends_with(['.', ' '])
                || part.len() > 255
                || part.contains(['\\', ':', '*', '?', '"', '<', '>', '|'])
                || part.chars().any(char::is_control)
                || crate::app_data::is_windows_reserved_app_data_key(part)
        })
    {
        return Err(fail("unsafe"));
    }
    Ok(())
}

fn checked(path: &Path) -> Result<Metadata> {
    let meta = fs::symlink_metadata(path)?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return Err(fail("unsafe"));
        }
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if meta.is_file() && meta.nlink() != 1 {
            return Err(fail("unsafe"));
        }
    }
    if !meta.is_file() && !meta.is_dir() {
        return Err(fail("unsafe"));
    }
    Ok(meta)
}

// Keep Linux mutations relative to a verified open directory. A concurrent
// replacement of a parent by a link must not redirect a rename or removal.
fn with_parent<T>(path: &Path, operation: impl FnOnce(&Path) -> Result<T>) -> Result<T> {
    let parent = path.parent().ok_or_else(|| fail("unsafe"))?;
    let name = path.file_name().ok_or_else(|| fail("unsafe"))?;
    if !checked(parent)?.is_dir() {
        return Err(fail("unsafe"));
    }
    #[cfg(target_os = "linux")]
    {
        use std::os::fd::AsRawFd;
        let handle = File::open(parent)?;
        let pinned = PathBuf::from(format!("/proc/self/fd/{}", handle.as_raw_fd()));
        if fs::read_link(&pinned)? != parent {
            return Err(fail("changed"));
        }
        operation(&pinned.join(name))
    }
    #[cfg(windows)]
    {
        // Hold the destination directory without FILE_SHARE_DELETE through
        // the whole mutation. A rename must not redirect a verified write.
        let canonical = parent.canonicalize()?;
        directory(parent, false)?;
        let (_pin, _) = windows_handle(&canonical, true)?;
        operation(&canonical.join(name))
    }
    #[cfg(not(any(target_os = "linux", windows)))]
    {
        operation(&parent.join(name))
    }
}

// Check each component before descending. Never create through a symlink.
fn directory(path: &Path, create: bool) -> Result<()> {
    if !path.is_absolute() || path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err(fail("unsafe"));
    }
    for dir in path
        .ancestors()
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .filter(|p| p.is_absolute())
    {
        match checked(dir) {
            Ok(meta) if meta.is_dir() => (),
            Err(e) if create && e.kind() == io::ErrorKind::NotFound => {
                with_parent(dir, |p| fs::create_dir(p))?;
                if !checked(dir)?.is_dir() {
                    return Err(fail("unsafe"));
                }
            }
            Err(e) => return Err(e),
            _ => return Err(fail("unsafe")),
        }
    }
    Ok(())
}

#[cfg(windows)]
fn windows_handle(path: &Path, folder: bool) -> Result<(File, (u64, u64))> {
    use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};
    use windows_sys::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, GetFinalPathNameByHandleW, BY_HANDLE_FILE_INFORMATION,
        FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    };
    let mut options = OpenOptions::new();
    options
        .read(true)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS);
    if folder {
        options.access_mode(0).share_mode(3);
    }
    let file = options.open(path)?;
    let handle = file.as_raw_handle();
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    let mut buffer = vec![0u16; path.as_os_str().len() + 2];
    // SAFETY: the File owns the live handle and both output buffers are valid.
    let len = unsafe {
        if GetFileInformationByHandle(handle, &mut info) == 0 {
            return Err(io::Error::last_os_error());
        }
        GetFinalPathNameByHandleW(handle, buffer.as_mut_ptr(), buffer.len() as u32, 0)
    } as usize;
    if len == 0
        || len >= buffer.len()
        || info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT != 0
        || (!folder && info.nNumberOfLinks != 1)
        || Path::new(&String::from_utf16_lossy(&buffer[..len])) != path
    {
        return Err(fail("unsafe"));
    }
    let id = (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow);
    Ok((file, (info.dwVolumeSerialNumber.into(), id)))
}

fn folder_id(path: &Path) -> Result<(u64, u64)> {
    directory(path, false)?;
    #[cfg(windows)]
    {
        windows_handle(path, true).map(|(_, id)| id)
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let meta = checked(path)?;
        Ok((meta.dev(), meta.ino()))
    }
}

fn open_regular(path: &Path) -> Result<File> {
    directory(path.parent().ok_or_else(|| fail("unsafe"))?, false)?;
    let before = checked(path)?;
    if !before.is_file() {
        return Err(fail("unsafe"));
    }
    #[cfg(windows)]
    let file = windows_handle(path, false)?.0;
    #[cfg(unix)]
    let file = with_parent(path, |p| File::open(p))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let after = file.metadata()?;
        if (before.dev(), before.ino()) != (after.dev(), after.ino()) {
            return Err(fail("changed"));
        }
    }
    Ok(file)
}

fn read_file(path: &Path, remaining: u64) -> Result<Vec<u8>> {
    let file = open_regular(path)?;
    let len = file.metadata()?.len();
    if len > remaining {
        return Err(fail("limit"));
    }
    let mut bytes = vec![0; len as usize];
    let mut reader = file;
    reader.read_exact(&mut bytes)?;
    if reader.read(&mut [0])? != 0 {
        return Err(fail("changed"));
    }
    Ok(bytes)
}

#[derive(Default)]
struct Tree {
    files: Files,
    folders: HashSet<String>,
}

#[derive(Default)]
struct Inventory {
    files: BTreeMap<String, (u64, SystemTime)>,
    folders: HashSet<String>,
    bytes: u64,
}

impl Inventory {
    fn scan(&mut self, root: &Path, prefix: &str) -> Result<()> {
        let dir = child(root, prefix);
        directory(&dir, false)?;
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let component = entry
                .file_name()
                .into_string()
                .map_err(|_| fail("unsafe"))?;
            let name = if prefix.is_empty() {
                component
            } else {
                format!("{prefix}/{component}")
            };
            validate_name(&name)?;
            let meta = checked(&entry.path())?;
            if meta.is_dir() {
                if self.folders.len() >= MAX_FILES {
                    return Err(fail("limit"));
                }
                self.folders.insert(name.clone());
                self.scan(root, &name)?;
            } else {
                if self.files.len() >= MAX_FILES {
                    return Err(fail("limit"));
                }
                if meta.len() > MAX_BYTES - self.bytes {
                    return Err(fail("limit"));
                }
                self.bytes += meta.len();
                self.files.insert(name, (meta.len(), meta.modified()?));
            }
        }
        Ok(())
    }
}

fn atomic_write(path: &Path, write: impl FnOnce(&mut File) -> Result<()>) -> Result<()> {
    let parent = path.parent().ok_or_else(|| fail("unsafe"))?;
    directory(parent, true)?;
    with_parent(path, |dest| {
        let pinned = dest.parent().ok_or_else(|| fail("unsafe"))?;
        let tmp = pinned.join(format!(".{}.tmp", Uuid::new_v4()));
        let mut options = OpenOptions::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.create_new(true).write(true).open(&tmp)?;
        let result = (|| {
            write(&mut file)?;
            file.sync_all()?;
            drop(file);
            directory(parent, false)?;
            if !checked(&tmp)?.is_file() {
                return Err(fail("unsafe"));
            }
            crate::app_data::replace_file(&tmp, dest)?;
            #[cfg(unix)]
            File::open(pinned)?.sync_all()?;
            Ok(())
        })();
        if result.is_err() && directory(parent, false).is_ok() {
            let _ = fs::remove_file(tmp);
        }
        result
    })
}

#[derive(Serialize, Deserialize)]
struct Header {
    scope: String,
    created: u64,
    safety: bool,
    #[serde(default)]
    automatic: bool,
    nonce: String,
    entries: Vec<(String, u64, String)>,
}

fn index(files: &Files) -> Vec<(String, u64, String)> {
    files
        .iter()
        .map(|(name, data)| (name.clone(), data.len() as u64, digest(data)))
        .collect()
}

#[derive(Serialize)]
struct Snapshot {
    id: String,
    created: u64,
    safety: bool,
    automatic: bool,
    #[serde(skip)]
    fingerprint: String,
    #[serde(skip)]
    disk_bytes: u64,
    count: usize,
    bytes: u64,
}

#[derive(Serialize)]
struct Preview {
    id: String,
    token: String,
    add: Vec<String>,
    replace: Vec<String>,
    remove: Vec<String>,
}

#[derive(Serialize)]
pub(crate) struct View {
    folder: String,
    session: String,
    history: Vec<Snapshot>,
    damaged: usize,
    storage: String,
    preview: Option<Preview>,
    auto: String,
}

struct Review {
    token: String,
    id: String,
    current: String,
}

struct Selection {
    root: PathBuf,
    storage: PathBuf,
    scope: String,
    session: String,
    game: u32,
    account: String,
    review: Option<Review>,
    identity: (u64, u64),
}

impl Selection {
    fn new(root: PathBuf, data: PathBuf, game: u32, account: String) -> Result<Self> {
        directory(&root, false)?;
        let root = root.canonicalize()?;
        if root.parent().is_none() || data.starts_with(&root) || root.starts_with(&data) {
            return Err(fail("unsafe"));
        }
        directory(&data, true)?;
        let data = data.canonicalize()?;
        if data.starts_with(&root) || root.starts_with(&data) {
            return Err(fail("unsafe"));
        }
        let scope = digest(&serde_json::to_vec(&(&account, game, &root))?);
        let storage = data.join("save-vault-v1").join(&scope);
        directory(&storage, true)?;
        let identity = folder_id(&root)?;
        Ok(Self {
            root,
            storage,
            scope,
            session: Uuid::new_v4().to_string(),
            game,
            account,
            review: None,
            identity,
        })
    }

    fn inventory(&self) -> Result<Inventory> {
        if folder_id(&self.root)? != self.identity {
            return Err(fail("changed"));
        }
        let mut inventory = Inventory::default();
        inventory.scan(&self.root, "")?;
        Ok(inventory)
    }

    fn capture(&self, inventory: &Inventory) -> Result<Tree> {
        let mut files = Files::new();
        for (name, (size, _)) in &inventory.files {
            let bytes = read_file(&child(&self.root, name), *size)?;
            if bytes.len() as u64 != *size {
                return Err(fail("changed"));
            }
            files.insert(name.clone(), bytes);
        }
        Ok(Tree {
            files,
            folders: inventory.folders.clone(),
        })
    }

    fn current(&self) -> Result<Tree> {
        self.capture(&self.inventory()?)
    }

    // Length-prefixed JSON manifest followed by the raw files in manifest order.
    // The filename binds scope, time, paths, lengths and SHA-256 digests.
    fn read(&self, id: &str, contents: bool) -> Result<(Snapshot, Files)> {
        if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(fail("unsafe"));
        }
        let mut file = open_regular(&self.storage.join(format!("{id}.rps")))?;
        let mut len = [0; 4];
        file.read_exact(&mut len)?;
        let len = u32::from_le_bytes(len) as usize;
        if len > MAX_HEADER {
            return Err(fail("corrupt"));
        }
        let mut raw = vec![0; len];
        file.read_exact(&mut raw)?;
        if digest(&raw) != id {
            return Err(fail("corrupt"));
        }
        let header: Header = serde_json::from_slice(&raw).map_err(|_| fail("corrupt"))?;
        let count = header.entries.len();
        let fingerprint = digest(&serde_json::to_vec(&header.entries)?);
        if header.scope != self.scope || count > MAX_FILES || (!header.safety && count == 0) {
            return Err(fail("corrupt"));
        }
        let mut bytes = 0;
        let mut files = Files::new();
        let mut seen = HashSet::new();
        for (name, size, hash) in header.entries {
            validate_name(&name)?;
            if size > MAX_BYTES - bytes || !seen.insert(name.to_lowercase()) {
                return Err(fail("corrupt"));
            }
            bytes += size;
            if contents {
                let mut data = vec![0; size as usize];
                file.read_exact(&mut data)?;
                if digest(&data) != hash {
                    return Err(fail("corrupt"));
                }
                files.insert(name, data);
            }
        }
        if file.metadata()?.len() != 4 + len as u64 + bytes {
            return Err(fail("corrupt"));
        }
        Ok((
            Snapshot {
                id: id.to_owned(),
                created: header.created,
                safety: header.safety,
                automatic: header.automatic && !header.safety,
                fingerprint,
                disk_bytes: 4 + len as u64 + bytes,
                count,
                bytes,
            },
            files,
        ))
    }

    fn view(&self) -> Result<View> {
        directory(&self.storage, false)?;
        let mut history = Vec::new();
        let mut damaged = 0;
        for (i, item) in fs::read_dir(&self.storage)?.enumerate() {
            if i >= MAX_HISTORY * 2 {
                return Err(fail("full"));
            }
            let name = item?.file_name();
            if let Some(id) = name.to_str().and_then(|n| n.strip_suffix(".rps")) {
                match self.read(id, false) {
                    Ok((item, _)) => history.push(item),
                    Err(_) => damaged += 1,
                }
            }
        }
        history.sort_by_key(|s| std::cmp::Reverse(s.created));
        Ok(View {
            folder: self.root.display().to_string(),
            session: self.session.clone(),
            history,
            damaged,
            storage: self.storage.display().to_string(),
            preview: None,
            auto: "off".into(),
        })
    }

    fn save(&self, files: &Files, safety: bool) -> Result<String> {
        let view = self.view()?;
        self.write_snapshot(files, index(files), safety, false, &view)
    }

    fn write_snapshot(
        &self,
        files: &Files,
        entries: Vec<(String, u64, String)>,
        safety: bool,
        automatic: bool,
        view: &View,
    ) -> Result<String> {
        // Reserve room for a restore and its reversal even at the manual limit.
        let limit = if safety { MAX_HISTORY + 2 } else { MAX_HISTORY };
        if view.history.len() + view.damaged >= limit {
            return Err(fail("full"));
        }
        if !safety && files.is_empty() {
            return Err(fail("empty"));
        }
        let header = Header {
            scope: self.scope.clone(),
            created: now_ms(),
            safety,
            automatic,
            nonce: Uuid::new_v4().to_string(),
            entries,
        };
        let mut names = HashSet::new();
        if files.keys().any(|name| !names.insert(name.to_lowercase())) {
            return Err(fail("unsafe"));
        }
        let raw = serde_json::to_vec(&header)?;
        if raw.len() > MAX_HEADER {
            return Err(fail("limit"));
        }
        let id = digest(&raw);
        let path = self.storage.join(format!("{id}.rps"));
        atomic_write(&path, |file| {
            file.write_all(&(raw.len() as u32).to_le_bytes())?;
            file.write_all(&raw)?;
            for bytes in files.values() {
                file.write_all(bytes)?;
            }
            Ok(())
        })?;
        // Never start replacing live data before the on-disk snapshot reads back cleanly.
        self.read(&id, true)?;
        Ok(id)
    }

    fn preview(&mut self, id: String) -> Result<Preview> {
        self.review = None;
        let (snapshot, target) = self.read(&id, true)?;
        if !snapshot.safety {
            let view = self.view()?;
            if view.history.len() + view.damaged > MAX_HISTORY {
                return Err(fail("full"));
            }
        }
        let current = self.current()?;
        let mut names = BTreeMap::new();
        let mut folders = current.folders.clone();
        for path in target.keys().chain(current.files.keys()) {
            if names
                .insert(path.to_lowercase(), path)
                .is_some_and(|previous| previous != path)
            {
                return Err(fail("unsafe"));
            }
            for (index, _) in path.match_indices('/') {
                folders.insert(path[..index].to_owned());
            }
        }
        // Refuse file/directory conflicts and case aliases before writing anything.
        if folders.len() > MAX_FILES {
            return Err(fail("limit"));
        }
        if folders
            .iter()
            .any(|dir| names.contains_key(&dir.to_lowercase()))
        {
            return Err(fail("unsafe"));
        }
        let token = Uuid::new_v4().to_string();
        let mut changes = Preview {
            id: id.clone(),
            token: token.clone(),
            add: vec![],
            replace: vec![],
            remove: vec![],
        };
        for (name, data) in &target {
            match current.files.get(name) {
                Some(previous) if previous != data => changes.replace.push(name.clone()),
                None => changes.add.push(name.clone()),
                _ => (),
            }
        }
        changes.remove = current
            .files
            .keys()
            .filter(|path| !target.contains_key(*path))
            .cloned()
            .collect();
        if !changes.add.is_empty() || !changes.replace.is_empty() || !changes.remove.is_empty() {
            self.review = Some(Review {
                token,
                id,
                current: digest(&serde_json::to_vec(&index(&current.files))?),
            });
        }
        Ok(changes)
    }

    fn restore(&mut self, token: &str, confirm: impl FnOnce(&Path) -> bool) -> Result<bool> {
        let review = self
            .review
            .take()
            .filter(|r| r.token == token)
            .ok_or_else(|| fail("changed"))?;
        allow_restore(&self.root)?;
        if !confirm(&self.root) {
            return Ok(false);
        }
        let (_, target) = self.read(&review.id, true)?;
        let current = self.current()?.files;
        if digest(&serde_json::to_vec(&index(&current))?) != review.current {
            return Err(fail("changed"));
        }
        self.save(&current, true)?;
        if self.current()?.files != current {
            return Err(fail("changed"));
        }
        allow_restore(&self.root)?;
        self.apply(&current, &target)
            .map_err(|_| fail("interrupted"))?;
        Ok(true)
    }

    fn apply(&self, current: &Files, target: &Files) -> Result<()> {
        // A verified, durable safety snapshot exists at this point. Shrink
        // before growing so even a partial restore stays inside the scan caps.
        for (name, old) in current {
            if !target.contains_key(name) {
                let path = child(&self.root, name);
                if &read_file(&path, MAX_BYTES)? != old {
                    return Err(fail("changed"));
                }
                with_parent(&path, |p| fs::remove_file(p))?;
            }
        }
        let mut writes: Vec<_> = target.iter().collect();
        writes.sort_by_key(|(name, data)| data.len() > current.get(*name).map_or(0, Vec::len));
        for (name, bytes) in writes {
            let previous = current.get(name);
            if previous == Some(bytes) {
                continue;
            }
            let path = child(&self.root, name);
            atomic_write(&path, |file| {
                file.write_all(bytes)?;
                match previous {
                    Some(old) if &read_file(&path, MAX_BYTES)? == old => Ok(()),
                    None if checked(&path).is_err_and(|e| e.kind() == io::ErrorKind::NotFound) => {
                        Ok(())
                    }
                    _ => Err(fail("changed")),
                }
            })?;
        }
        if &self.current()?.files != target {
            return Err(fail("changed"));
        }
        Ok(())
    }
}

// Paths in a Windows canonical (verbatim) path must use native separators.
fn child(root: &Path, name: &str) -> PathBuf {
    let mut path = root.to_path_buf();
    path.extend(name.split('/').filter(|part| !part.is_empty()));
    path
}

fn allow_restore(root: &Path) -> Result<()> {
    for component in root.components() {
        let name = component.as_os_str().to_string_lossy();
        if ["steam", "steamapps", "steamlibrary", "userdata", ".steam"]
            .iter()
            .any(|reserved| name.eq_ignore_ascii_case(reserved))
        {
            return Err(fail("steam"));
        }
    }
    if let Some(steam) = crate::app_data::read_app_setting_string("steamPath")
        .filter(|path| !path.is_empty())
        .and_then(|path| PathBuf::from(path).canonicalize().ok())
    {
        if root.starts_with(&steam) || steam.starts_with(root) {
            return Err(fail("steam"));
        }
    }
    Ok(())
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Grant {
    root: PathBuf,
    identity: (u64, u64),
    scope: String,
    paused: bool,
}

impl Grant {
    fn from_picker(vault: &Selection) -> Result<Self> {
        if folder_id(&vault.root)? != vault.identity {
            return Err(fail("changed"));
        }
        Ok(Self {
            root: vault.root.clone(),
            identity: vault.identity,
            scope: vault.scope.clone(),
            paused: false,
        })
    }

    fn reopen(&self, data: &Path, account: &str, game: u32) -> Result<Selection> {
        // Require an existing picker-created scope before touching the source.
        let scope = digest(&serde_json::to_vec(&(account, game, &self.root))?);
        if scope != self.scope
            || self.root.parent().is_none()
            || self.root.starts_with(data)
            || data.starts_with(&self.root)
        {
            return Err(fail("unsafe"));
        }
        let storage = data.join("save-vault-v1").join(&scope);
        directory(&storage, false)?;
        if folder_id(&self.root)? != self.identity || self.root.canonicalize()? != self.root {
            return Err(fail("changed"));
        }
        Ok(Selection {
            root: self.root.clone(),
            storage,
            scope,
            session: Uuid::new_v4().to_string(),
            game,
            account: account.to_owned(),
            review: None,
            identity: self.identity,
        })
    }
}

type Grants = BTreeMap<u32, Grant>;

fn grant_path(data: &Path, account: &str) -> PathBuf {
    data.join("save-vault-v1")
        .join(format!("auto-{}.json", digest(account.as_bytes())))
}

fn load_grants(data: &Path, account: &str) -> Result<Grants> {
    let raw = match read_file(&grant_path(data, account), MAX_HEADER as u64) {
        Ok(raw) => raw,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Grants::new()),
        Err(e) => return Err(e),
    };
    let grants: Grants = serde_json::from_slice(&raw).map_err(|_| fail("registry"))?;
    if grants.len() > MAX_GAMES || grants.contains_key(&0) {
        return Err(fail("registry"));
    }
    Ok(grants)
}

fn store_grants(data: &Path, account: &str, grants: &Grants) -> Result<()> {
    let raw = serde_json::to_vec(grants)?;
    if grants.len() > MAX_GAMES || raw.len() > MAX_HEADER {
        return Err(fail("games"));
    }
    atomic_write(&grant_path(data, account), |file| file.write_all(&raw))
}

#[derive(Default)]
struct Probe {
    scanned: Option<Instant>,
    stamp: Option<String>,
    settled: bool,
    state: Option<&'static str>,
    next_copy: u64,
}

impl Probe {
    fn check(&mut self, vault: &Selection, now: u64) -> Result<&'static str> {
        let inventory = vault.inventory()?;
        if inventory.files.is_empty() {
            self.stamp = None;
            return Ok("empty");
        }
        let stamp = digest(&serde_json::to_vec(&inventory.files)?);
        if self.stamp.as_ref() != Some(&stamp) {
            self.stamp = Some(stamp);
            self.settled = false;
            return Ok("waiting");
        }
        if self.settled {
            return Ok("current");
        }
        if now < self.next_copy {
            return Ok("cooldown");
        }
        let view = vault.view()?;
        if let Some(last) = view.history.iter().find(|item| item.automatic) {
            self.next_copy = last.created.min(now).saturating_add(INTERVAL_MS);
            if now < self.next_copy {
                return Ok("cooldown");
            }
        }
        if view.history.len() + view.damaged >= MAX_HISTORY {
            return Err(fail("full"));
        }
        let tree = vault.capture(&inventory)?;
        if vault.inventory()?.files != inventory.files {
            return Err(fail("changed"));
        }
        let entries = index(&tree.files);
        let fingerprint = digest(&serde_json::to_vec(&entries)?);
        if let Some(previous) = view
            .history
            .iter()
            .find(|s| !s.safety && s.fingerprint == fingerprint)
        {
            // A valid header alone does not prove that the payload survived.
            if vault.read(&previous.id, true).is_ok() {
                self.settled = true;
                return Ok("current");
            }
        }
        // Leave enough headroom for a full safety copy during manual restore.
        if fs2::available_space(&vault.storage)?
            < inventory.bytes + MAX_BYTES + 2 * MAX_HEADER as u64 + 8
        {
            return Err(fail("full"));
        }
        let id = vault.write_snapshot(&tree.files, entries, false, true, &view)?;
        self.next_copy = now.saturating_add(INTERVAL_MS);
        // Only prune older automatic copies after the new one verified on disk.
        vault.prune(&view, &id)?;
        self.settled = true;
        Ok("saved")
    }
}

impl Selection {
    fn prune(&self, previous: &View, newest: &str) -> Result<()> {
        let mut bytes = self.read(newest, false)?.0.disk_bytes;
        for (i, snapshot) in previous.history.iter().filter(|s| s.automatic).enumerate() {
            bytes += snapshot.disk_bytes;
            if i + 1 >= MAX_AUTOS || bytes > AUTO_BYTES {
                let path = self.storage.join(format!("{}.rps", snapshot.id));
                directory(&self.storage, false)?;
                if self.read(&snapshot.id, false)?.0.automatic {
                    with_parent(&path, |p| fs::remove_file(p))?;
                }
            }
        }
        Ok(())
    }
}

#[derive(Default)]
struct Worker {
    account: String,
    probes: BTreeMap<u32, Probe>,
}

#[derive(Serialize)]
#[serde(untagged)]
pub(crate) enum Reply {
    Vault(Box<View>),
    Tick { game: u32, state: &'static str },
}

impl Worker {
    fn tick(&mut self, data: &Path, grants: &Grants) -> Option<Reply> {
        let now = Instant::now();
        let (&game, grant) = grants
            .iter()
            .filter(|(_, g)| !g.paused)
            .min_by_key(|(id, _)| self.probes.get(*id).and_then(|p| p.scanned))?;
        let probe = self.probes.entry(game).or_default();
        if probe
            .scanned
            .is_some_and(|last| now.duration_since(last) < STABLE)
        {
            return Some(Reply::Tick {
                game: 0,
                state: "idle",
            });
        }
        probe.scanned = Some(now);
        let state = match grant
            .reopen(data, &self.account, game)
            .and_then(|vault| probe.check(&vault, now_ms()))
        {
            Ok(state) => state,
            Err(error) => {
                probe.stamp = None;
                match error.to_string().as_str() {
                    "unsafe" => "unsafe",
                    "limit" => "limit",
                    "full" => "full",
                    "changed" => "changed",
                    _ => "unavailable",
                }
            }
        };
        probe.state = Some(if state == "saved" { "current" } else { state });
        Some(Reply::Tick { game, state })
    }

    fn status(&self, game: u32, grants: &Grants) -> String {
        match grants.get(&game) {
            None => "off",
            Some(grant) if grant.paused => "paused",
            Some(_) => self
                .probes
                .get(&game)
                .and_then(|p| p.state)
                .unwrap_or("waiting"),
        }
        .into()
    }
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum Action {
    Choose {},
    Open {},
    Enable {},
    Pause {},
    Resume {},
    Disable {},
    Tick {},
    Refresh {},
    Backup {},
    Preview { id: String },
    Restore { token: String },
}

static WORKER: Mutex<Option<Worker>> = Mutex::new(None);
static SELECTION: Mutex<Option<Selection>> = Mutex::new(None);

#[tauri::command]
pub(crate) async fn save_vault(
    app: tauri::AppHandle,
    account: String,
    game: u32,
    session: Option<String>,
    request: Action,
    it: bool,
) -> std::result::Result<Option<Reply>, String> {
    crate::io_task::run(move || {
        handle(&app, account, game, session, request, it).map_err(|error| error.to_string())
    })
    .await
}

fn handle(
    app: &tauri::AppHandle,
    account: String,
    game: u32,
    session: Option<String>,
    request: Action,
    it: bool,
) -> Result<Option<Reply>> {
    if (game == 0) != matches!(request, Action::Tick {})
        || account.is_empty()
        || account.len() > 128
    {
        return Err(fail("unsafe"));
    }
    let mut active = SELECTION.try_lock().map_err(|_| fail("busy"))?;
    let mut guard = WORKER.try_lock().map_err(|_| fail("busy"))?;
    let worker = guard.get_or_insert_with(Worker::default);
    if worker.account != account {
        worker.account = account.clone();
        worker.probes.clear();
    }
    let data = crate::app_data_dir().ok_or_else(|| fail("storage"))?;
    match directory(&data, matches!(request, Action::Choose {})) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        result => result?,
    }
    let data = data.canonicalize()?;
    let mut grants = load_grants(&data, &account)?;
    if matches!(request, Action::Tick {}) {
        return Ok(worker.tick(&data, &grants));
    }
    if matches!(request, Action::Open {}) {
        let Some(grant) = grants.get(&game) else {
            return Ok(None);
        };
        let selected = match grant.reopen(&data, &account, game) {
            Ok(selected) => selected,
            Err(_) => {
                // A disconnected or replaced folder must still be revocable.
                return Ok(Some(Reply::Vault(Box::new(View {
                    folder: grant.root.display().to_string(),
                    storage: String::new(),
                    session: String::new(),
                    history: vec![],
                    damaged: 0,
                    preview: None,
                    auto: if grant.paused {
                        "paused"
                    } else {
                        "unavailable"
                    }
                    .into(),
                }))));
            }
        };
        let mut view = selected.view()?;
        view.auto = worker.status(game, &grants);
        *active = Some(selected);
        return Ok(Some(Reply::Vault(Box::new(view))));
    }
    if matches!(request, Action::Disable {}) {
        grants.remove(&game);
        store_grants(&data, &account, &grants)?;
        worker.probes.remove(&game);
        if !active.as_ref().is_some_and(|v| {
            v.game == game && v.account == account && session.as_ref() == Some(&v.session)
        }) {
            return Ok(None);
        }
    }
    if matches!(request, Action::Choose {}) && grants.contains_key(&game) {
        return Err(fail("session"));
    }
    if matches!(request, Action::Choose {}) {
        let title = if it {
            "Seleziona la cartella dei salvataggi"
        } else {
            "Choose your save folder"
        };
        let Some(folder) = app
            .dialog()
            .file()
            .set_title(format!("{title} · App {game}"))
            .blocking_pick_folder()
        else {
            return Ok(None);
        };
        let root = folder.into_path().map_err(|_| fail("unsafe"))?;
        let selected = Selection::new(root, data, game, account)?;
        let view = selected.view()?;
        *active = Some(selected);
        return Ok(Some(Reply::Vault(Box::new(view))));
    }
    let vault = active
        .as_mut()
        .filter(|v| v.game == game && v.account == account && session.as_ref() == Some(&v.session))
        .ok_or_else(|| fail("session"))?;
    let preview = match request {
        Action::Choose {} | Action::Open {} | Action::Tick {} => unreachable!(),
        Action::Refresh {} | Action::Disable {} => None,
        Action::Enable {} | Action::Pause {} | Action::Resume {} => {
            if matches!(request, Action::Enable {}) {
                if grants.contains_key(&game) {
                    return Err(fail("session"));
                }
                grants.insert(game, Grant::from_picker(vault)?);
            } else {
                let grant = grants
                    .get_mut(&game)
                    .filter(|grant| grant.scope == vault.scope)
                    .ok_or_else(|| fail("session"))?;
                grant.paused = matches!(request, Action::Pause {});
            }
            store_grants(&data, &account, &grants)?;
            worker.probes.remove(&game);
            vault.review = None;
            None
        }
        Action::Backup {} => {
            vault.review = None;
            vault.save(&vault.current()?.files, false)?;
            None
        }
        Action::Preview { id } => Some(vault.preview(id)?),
        Action::Restore { token } => {
            let warning = if it {
                "Ripristinare la copia? I file assenti dalla copia saranno eliminati. Prima verrà creata una copia di sicurezza."
            } else {
                "Restore this backup? Files missing from the backup will be removed. A safety copy will be saved first."
            };
            vault.restore(&token, |root| {
                app.dialog()
                    .message(format!("{warning}\n\nApp {game}\n{}", root.display()))
                    .title("Repressurizer")
                    .buttons(MessageDialogButtons::OkCancel)
                    .blocking_show()
            })?;
            None
        }
    };
    let mut view = vault.view()?;
    view.preview = preview;
    view.auto = worker.status(game, &grants);
    Ok(Some(Reply::Vault(Box::new(view))))
}

#[cfg(test)]
mod tests {
    use super::*;
    struct Sandbox(PathBuf);
    impl Sandbox {
        fn create() -> Self {
            let path = std::env::temp_dir()
                .canonicalize()
                .unwrap()
                .join(format!("rp-vault-{}", Uuid::new_v4()));
            fs::create_dir(&path).unwrap();
            fs::create_dir(path.join("saves")).unwrap();
            Self(path)
        }
        fn select(&self, game: u32) -> Selection {
            Selection::new(
                self.0.join("saves"),
                self.0.join("data"),
                game,
                "123".to_owned(),
            )
            .unwrap()
        }
    }
    impl Drop for Sandbox {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn grants_survive_restart_but_not_account_game_or_folder_changes() {
        let temp = Sandbox::create();
        let data = temp.0.join("data");
        let vault = temp.select(1);
        let mut grants = Grants::from([(1, Grant::from_picker(&vault).unwrap())]);
        grants.get_mut(&1).unwrap().paused = true;
        store_grants(&data, "123", &grants).unwrap();
        let grants = load_grants(&data, "123").unwrap();
        assert!(load_grants(&data, "other").unwrap().is_empty());
        assert!(Worker::default().tick(&data, &grants).is_none());
        let grant = &grants[&1];
        assert!(grant.paused);
        assert!(grant.reopen(&data, "other", 1).is_err());
        assert!(grant.reopen(&data, "123", 2).is_err());
        let reopened = grant.reopen(&data, "123", 1).unwrap();
        assert_ne!(vault.session, reopened.session);
        assert_eq!(vault.scope, reopened.scope);
        fs::rename(&vault.root, temp.0.join("old")).unwrap();
        fs::create_dir(&vault.root).unwrap();
        assert!(grant.reopen(&data, "123", 1).is_err());
        store_grants(&data, "123", &Grants::new()).unwrap();
        assert!(load_grants(&data, "123").unwrap().is_empty());
    }

    #[test]
    fn automatic_copies_require_stability_and_throttle_across_restarts() {
        let temp = Sandbox::create();
        let data = temp.0.join("data");
        let vault = temp.select(1);
        let grants = Grants::from([(1, Grant::from_picker(&vault).unwrap())]);
        let mut worker = Worker {
            account: "123".into(),
            ..Worker::default()
        };
        let path = vault.root.join("slot");
        fs::write(&path, "a").unwrap();
        assert!(matches!(
            worker.tick(&data, &grants),
            Some(Reply::Tick {
                state: "waiting",
                ..
            })
        ));
        assert!(matches!(
            worker.tick(&data, &grants),
            Some(Reply::Tick { state: "idle", .. })
        ));
        fs::write(&path, "next").unwrap();
        let probe = worker.probes.get_mut(&1).unwrap();
        assert_eq!(probe.check(&vault, now_ms()).unwrap(), "waiting");
        assert!(vault.view().unwrap().history.is_empty());
        assert_eq!(probe.check(&vault, now_ms()).unwrap(), "saved");
        let history = vault.view().unwrap().history;
        assert_eq!(history.len(), 1);
        assert!(history[0].automatic);
        assert!(!history[0].safety);
        let mut restarted = Probe::default();
        let now = history[0].created;
        assert_eq!(restarted.check(&vault, now).unwrap(), "waiting");
        assert_eq!(restarted.check(&vault, now).unwrap(), "cooldown");
        assert_eq!(
            restarted.check(&vault, now + INTERVAL_MS).unwrap(),
            "current"
        );
        assert_eq!(vault.view().unwrap().history.len(), 1);
        fs::remove_file(path).unwrap();
        assert_eq!(restarted.check(&vault, now + INTERVAL_MS).unwrap(), "empty");
        assert_eq!(vault.view().unwrap().history.len(), 1);
    }

    #[test]
    fn automatic_rotation_keeps_manual_and_safety_copies() {
        let temp = Sandbox::create();
        let vault = temp.select(1);
        let slot = vault.root.join("slot");
        fs::write(&slot, "original").unwrap();
        let files = vault.current().unwrap().files;
        let manual = vault.save(&files, false).unwrap();
        let safety = vault.save(&files, true).unwrap();
        let mut probe = Probe::default();
        let now = now_ms();
        assert_eq!(probe.check(&vault, now).unwrap(), "waiting");
        assert_eq!(probe.check(&vault, now).unwrap(), "current");
        for i in 1..=MAX_AUTOS + 2 {
            fs::write(&slot, vec![1u8; i]).unwrap();
            let step = now + i as u64 * INTERVAL_MS;
            assert_eq!(probe.check(&vault, step).unwrap(), "waiting");
            assert_eq!(probe.check(&vault, step).unwrap(), "saved");
        }
        let history = vault.view().unwrap().history;
        assert_eq!(history.len(), MAX_AUTOS + 2);
        assert_eq!(vault.read(&manual, true).unwrap().1, files);
        assert_eq!(vault.read(&safety, true).unwrap().1, files);
        assert_eq!(fs::read(slot).unwrap(), vec![1u8; MAX_AUTOS + 2]);
    }

    #[test]
    fn steam_trees_are_read_only() {
        let temp = Sandbox::create();
        let steam = temp.0.join("Steam").join("userdata");
        fs::create_dir_all(&steam).unwrap();
        let mut vault = Selection::new(steam, temp.0.join("data"), 1, "123".into()).unwrap();
        let path = vault.root.join("slot");
        fs::write(&path, "original").unwrap();
        let id = vault.save(&vault.current().unwrap().files, false).unwrap();
        fs::write(&path, "current").unwrap();
        let plan = vault.preview(id).unwrap();
        assert_eq!(
            vault
                .restore(&plan.token, |_| true)
                .unwrap_err()
                .to_string(),
            "steam"
        );
        assert_eq!(fs::read(path).unwrap(), b"current");
    }

    #[cfg(unix)]
    #[test]
    fn worker_rejects_symlinked_grant_registry_and_nested_links() {
        use std::os::unix::fs::symlink;
        let temp = Sandbox::create();
        let data = temp.0.join("data");
        let vault = temp.select(1);
        let outside = temp.0.join("outside");
        fs::write(&outside, "{}").unwrap();
        symlink(&outside, grant_path(&data, "123")).unwrap();
        assert!(load_grants(&data, "123").is_err());
        symlink(&outside, vault.root.join("slot")).unwrap();
        assert!(Probe::default().check(&vault, now_ms()).is_err());
        assert!(vault.view().unwrap().history.is_empty());
    }

    #[test]
    fn preview_then_restore_and_reverse_all_file_changes() {
        let temp = Sandbox::create();
        let mut vault = temp.select(1);
        let slot = vault.root.join("slot");
        let later = vault.root.join("later");
        fs::create_dir(vault.root.join("sub")).unwrap();
        fs::write(vault.root.join("sub/old"), [1, 2, 3]).unwrap();
        fs::write(&slot, "first").unwrap();
        let initial = vault.current().unwrap().files;
        let id = vault.save(&initial, false).unwrap();
        fs::remove_dir_all(vault.root.join("sub")).unwrap();
        fs::write(&later, "later").unwrap();
        fs::write(&slot, "second").unwrap();
        let live = vault.current().unwrap().files;
        let plan = vault.preview(id.clone()).unwrap();
        assert_eq!(plan.add, ["sub/old"]);
        assert_eq!(plan.remove, ["later"]);
        assert_eq!(plan.replace, ["slot"]);
        assert_eq!(vault.current().unwrap().files, live);
        assert_eq!(vault.view().unwrap().history.len(), 1);
        assert!(vault.restore(&plan.token, |_| true).unwrap());
        assert_eq!(vault.current().unwrap().files, initial);
        assert!(vault.restore(&plan.token, |_| true).is_err());
        let again = temp.select(1);
        let safety = again
            .view()
            .unwrap()
            .history
            .into_iter()
            .find(|item| item.safety)
            .unwrap();
        assert_eq!(again.read(&safety.id, true).unwrap().1, live);
        let plan = vault.preview(safety.id).unwrap();
        vault.restore(&plan.token, |_| true).unwrap();
        assert_eq!(vault.current().unwrap().files, live);
        assert!(temp.select(2).read(&id, true).is_err());
    }

    #[test]
    fn cancellation_stale_files_and_damage_leave_live_files_untouched() {
        let temp = Sandbox::create();
        let mut vault = temp.select(1);
        let slot = vault.root.join("slot");
        fs::write(&slot, "saved").unwrap();
        let id = vault.save(&vault.current().unwrap().files, false).unwrap();
        fs::write(&slot, "live").unwrap();
        let plan = vault.preview(id.clone()).unwrap();
        assert!(!vault.restore(&plan.token, |_| false).unwrap());
        assert_eq!(fs::read(&slot).unwrap(), b"live");
        let plan = vault.preview(id.clone()).unwrap();
        fs::write(&slot, "edit").unwrap();
        assert!(vault.restore(&plan.token, |_| true).is_err());
        let plan = vault.preview(id.clone()).unwrap();
        let path = vault.storage.join(format!("{id}.rps"));
        let mut data = fs::read(&path).unwrap();
        *data.last_mut().unwrap() ^= 1;
        fs::write(path, data).unwrap();
        assert!(vault.restore(&plan.token, |_| true).is_err());
        assert!(vault.preview(id).is_err());
        assert_eq!(fs::read(slot).unwrap(), b"edit");
        assert_eq!(vault.view().unwrap().history.len(), 1);
    }

    #[test]
    fn no_path_arguments_traversal_overlap_or_oversized_files() {
        for name in [
            "",
            "..",
            ".",
            "a/../b",
            "/tmp",
            "a//b",
            "C:/file",
            "a\\b",
            "NUL.sav",
            "bad:stream",
            "a/",
        ] {
            assert!(validate_name(name).is_err(), "{name}");
        }
        assert!(
            serde_json::from_str::<Action>(r#"{"action":"preview","id":"123","path":"/tmp"}"#)
                .is_err()
        );
        for action in ["open", "enable", "pause", "resume", "disable", "tick"] {
            let input = serde_json::json!({ "action": action, "path": "/tmp" });
            assert!(serde_json::from_value::<Action>(input).is_err());
            assert!(
                serde_json::from_value::<Action>(serde_json::json!({ "action": action })).is_ok()
            );
        }
        let temp = Sandbox::create();
        let vault = temp.select(1);
        assert!(vault.read("../foo", true).is_err());
        assert!(Selection::new(temp.0.clone(), vault.storage.clone(), 1, "a".to_owned()).is_err());
        File::create(vault.root.join("huge"))
            .unwrap()
            .set_len(MAX_BYTES + 1)
            .unwrap();
        assert!(vault.current().is_err());
    }

    #[test]
    fn unavailable_safety_storage_blocks_restore_before_any_live_write() {
        let temp = Sandbox::create();
        let mut vault = temp.select(1);
        let path = vault.root.join("slot");
        fs::write(&path, "old").unwrap();
        let id = vault.save(&vault.current().unwrap().files, false).unwrap();
        fs::write(&path, "new").unwrap();
        let plan = vault.preview(id).unwrap();
        // Fill all reserved slots after the review without needing large data.
        for i in 0..=MAX_HISTORY {
            fs::write(vault.storage.join(format!("{i}.rps")), []).unwrap();
        }
        let error = vault.restore(&plan.token, |_| true).unwrap_err();
        assert_eq!(error.to_string(), "full");
        assert_eq!(fs::read(path).unwrap(), b"new");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn parent_swap_cannot_redirect_removal() {
        use std::os::unix::fs::symlink;
        let temp = Sandbox::create();
        let selected = temp.0.join("saves");
        let outside = temp.0.join("outside");
        fs::create_dir(&outside).unwrap();
        fs::write(selected.join("slot"), "selected").unwrap();
        fs::write(outside.join("slot"), "untouched").unwrap();
        with_parent(&selected.join("slot"), |path| {
            fs::rename(&selected, temp.0.join("moved"))?;
            symlink(&outside, &selected)?;
            fs::remove_file(path)
        })
        .unwrap();
        assert_eq!(fs::read(outside.join("slot")).unwrap(), b"untouched");
    }

    #[cfg(unix)]
    #[test]
    fn refuses_links_in_sources_destination_and_vault() {
        use std::os::unix::fs::symlink;
        let temp = Sandbox::create();
        let mut vault = temp.select(1);
        let slot = vault.root.join("slot");
        let outside = temp.0.join("outside");
        fs::write(&slot, "slot").unwrap();
        fs::write(&outside, "untouched").unwrap();
        let id = vault.save(&vault.current().unwrap().files, false).unwrap();
        fs::remove_file(&slot).unwrap();
        let plan = vault.preview(id.clone()).unwrap();
        symlink(&outside, &slot).unwrap();
        assert!(vault.restore(&plan.token, |_| true).is_err());
        assert_eq!(fs::read(&outside).unwrap(), b"untouched");
        fs::remove_file(&slot).unwrap();
        fs::hard_link(&outside, &slot).unwrap();
        assert!(vault.current().is_err());
        fs::remove_file(&slot).unwrap();
        symlink(&temp.0, &slot).unwrap();
        assert!(vault.current().is_err());
        let path = vault.storage.join(format!("{id}.rps"));
        fs::remove_file(&path).unwrap();
        symlink(&outside, &path).unwrap();
        assert!(vault.read(&id, true).is_err());
    }
}
