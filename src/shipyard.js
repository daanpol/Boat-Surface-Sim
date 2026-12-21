// The browser registers its binary asset loader once, before creating any
// boats. Headless physics callers can build without DOM or WebGL dependencies.
let install;
export function configureYard(loader){install=loader}
export function installStockModel(id,group){
  if(!install)return false;
  install(id,group);
  return true;
}
