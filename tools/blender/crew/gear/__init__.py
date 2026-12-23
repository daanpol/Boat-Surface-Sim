"""Gear of the crew: helmets, masks, collars, glasses, caps, vests, boots and shoes. This text is the interface.

SPACE     Metres, Blender axes, on the upright figure of figure.load(): +X his right (starboard), +Y ahead (the bow),
          +Z up, soles on z = 0, 1.78 m tall. Model every part ON the figure in this rest pose. The simulator moves it.

A BUILDER is a function `name(fig, detail='near') -> [objects]`. `fig` is a figure.Figure: fig.joints['head'].head is
          the pivot of the skull at (0, .012, 1.612), eyes at (+-.0347, .128, 1.664), ears near (+-.09, .035, 1.66).
          figure.surface(fig.body, 2) gives the skin as a mesh to fit on and to shrink-wrap against.
OBJECT    one mesh per part that moves as one, scale and modifiers applied, manifold where it can be seen, real
          thickness (no paper edges), smooth shading with sharp or bevelled edges where the real thing has them.
          obj['bone']   the joint that carries it: 'head', 'chest', 'foot_L', 'hand_R', ... (names in figure.ORDER)
                        or '' when the object has its own vertex groups named after joints (a vest, a shoe that bends)
          obj['layer']  1 for everything the helm camera must not see: all on the head, the rear of a collar
          obj['detail'] texture density relative to cloth, default 1. A helmet 1.2, glasses 2
MATERIAL  one slot per real material, made with hz.materials.pbr, flat values: sRGB base colour, roughness, metalness.
          Names `<surface>_<label>`: paint_shell, plastic_vent, rubber_seal, fabric_liner, fabric_webbing_strap,
          leather_cheek, alloy_screw, chrome_ring, foam_pad ... See-through parts: `visor_<label>` with the tint as base
          colour and alpha = opacity. The slots are baked into one atlas later: no image textures, no noise.
UV        one layer 'UVMap', every island unique, no stretching above 20 %, island scale even within the object. A
          mirrored half may lie on top of the other half when nothing on it is lettered (saves texture).
PAINT     a painted shell gets its graphics from a function `paint_<name>(canvas)` in the same file. It receives a
          paint.Canvas whose texels know their rest position in metres and fills stripes, lettering and seams.
          accent=1 marks places that take the team colour of the boat (paint them white or light grey).
          No brand names or logos of others. Own marks: 'KEEL', 'KEEL 42', numbers, plain names of functions (RADIO, AIR).
HI        an object '<name>_hi' at the same place is baked into the normal map of '<name>': stitches, seams, vents, tread.
BUDGET    triangles for detail='near', all parts of a builder together, as listed in its docstring. Spend them on the
          outline and on edges that catch light, not on flat areas. Distant levels are made automatically.
LOOK      `run.mjs tools/blender/crew/gear/look.py -- <builder> [...]` renders builders on the head or body to
          C:/Claude Scratch/BoatSim/shots/crew/gear/. Judge them next to photos of the real thing.
"""
