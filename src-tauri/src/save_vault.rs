//! Only a native picker grants access. The renderer gets a short-lived capability,
//! never a path argument. Backups live outside the selected tree in app data.
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashSet},
    fs::{self, File, Metadata, OpenOptions},
    io::{self, Read, Write},
    path::{Component, Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use uuid::Uuid;

const MAX_BYTES: u64 = 64 * 1024 * 1024;
const MAX_FILES: usize = 1024;
const MAX_DEPTH: usize = 12;
const MAX_HISTORY: usize = 100;
const MAX_HEADER: usize = 2 * 1024 * 1024;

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
    #[cfg(not(target_os = "linux"))]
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

fn open_regular(path: &Path) -> Result<File> {
    directory(path.parent().ok_or_else(|| fail("unsafe"))?, false)?;
    let before = checked(path)?;
    if !before.is_file() {
        return Err(fail("unsafe"));
    }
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
    bytes: u64,
}

impl Tree {
    fn scan(&mut self, root: &Path, prefix: &str) -> Result<()> {
        let dir = root.join(prefix);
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
            if checked(&entry.path())?.is_dir() {
                if self.folders.len() >= MAX_FILES {
                    return Err(fail("limit"));
                }
                self.folders.insert(name.clone());
                self.scan(root, &name)?;
            } else {
                if self.files.len() >= MAX_FILES {
                    return Err(fail("limit"));
                }
                let bytes = read_file(&entry.path(), MAX_BYTES - self.bytes)?;
                self.bytes += bytes.len() as u64;
                self.files.insert(name, bytes);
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
    #[cfg(unix)]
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
        #[cfg(unix)]
        let identity = {
            use std::os::unix::fs::MetadataExt;
            let metadata = checked(&root)?;
            (metadata.dev(), metadata.ino())
        };
        Ok(Self {
            root,
            storage,
            scope,
            session: Uuid::new_v4().to_string(),
            game,
            account,
            review: None,
            #[cfg(unix)]
            identity,
        })
    }

    fn current(&self) -> Result<Tree> {
        directory(&self.root, false)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            let metadata = checked(&self.root)?;
            if (metadata.dev(), metadata.ino()) != self.identity {
                return Err(fail("changed"));
            }
        }
        let mut tree = Tree::default();
        tree.scan(&self.root, "")?;
        Ok(tree)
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
        })
    }

    fn save(&self, files: &Files, safety: bool) -> Result<String> {
        let view = self.view()?;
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
            created: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64,
            safety,
            nonce: Uuid::new_v4().to_string(),
            entries: index(files),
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
        self.apply(&current, &target)
            .map_err(|_| fail("interrupted"))?;
        Ok(true)
    }

    fn apply(&self, current: &Files, target: &Files) -> Result<()> {
        // A verified, durable safety snapshot exists at this point. Shrink
        // before growing so even a partial restore stays inside the scan caps.
        for (name, old) in current {
            if !target.contains_key(name) {
                let path = self.root.join(name);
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
            let path = self.root.join(name);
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

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum Action {
    Choose,
    Refresh,
    Backup,
    Preview { id: String },
    Restore { token: String },
}

static SELECTION: Mutex<Option<Selection>> = Mutex::new(None);

#[tauri::command]
pub(crate) async fn save_vault(
    app: tauri::AppHandle,
    account: String,
    game: u32,
    session: Option<String>,
    request: Action,
    it: bool,
) -> std::result::Result<Option<View>, String> {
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
) -> Result<Option<View>> {
    if game == 0 || account.is_empty() || account.len() > 128 {
        return Err(fail("unsafe"));
    }
    let mut active = SELECTION.try_lock().map_err(|_| fail("busy"))?;
    if matches!(request, Action::Choose) {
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
        let data = crate::app_data_dir().ok_or_else(|| fail("storage"))?;
        let selected = Selection::new(root, data, game, account)?;
        let view = selected.view()?;
        *active = Some(selected);
        return Ok(Some(view));
    }
    let vault = active
        .as_mut()
        .filter(|v| v.game == game && v.account == account && session.as_ref() == Some(&v.session))
        .ok_or_else(|| fail("session"))?;
    let preview = match request {
        Action::Choose => unreachable!(),
        Action::Refresh => None,
        Action::Backup => {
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
    Ok(Some(view))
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
