export function gameLinks(appId: number) {
  if (!Number.isSafeInteger(appId) || appId <= 0 || appId >= 0x80000000) return null;
  return {
    wiki: "https://www.pcgamingwiki.com/api/appid.php?appid=" + appId,
    database: "https://steamdb.info/app/" + appId + "/",
  };
}
