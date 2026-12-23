// Built from the embedded map data of one course. The world owner replaces
// this placeholder. See design/CONTRACT.md for the interface.
export async function loadWorld(course){
  throw Error('No world runtime for '+course.id);
}
