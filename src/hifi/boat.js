// Install one prepared glTF boat into the vessel group. The runtime owner
// extends this file. Keep the signature: fleet-models.js calls it.
export function installHifi(id,group,gltf){
  group.add(gltf.scene.clone(true));
}
