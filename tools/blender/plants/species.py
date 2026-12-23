"""The plants of the kit: size, habit, leaves and bark of every species, and the seeds of its variants.

Sizes in metres. cards = leaf cards per clump (or per plant) for the three levels of detail, card_size = their height.
lai = square metres of leaf over one square metre of ground, it sets how dark the inside of the crown gets.
tint multiplies the leaf colour, vary is the spread of colour between two plants, gloss scales the sheen of the leaves.
wet plants may stand in water, their origin is the waterline. Every variant is (seed, size factor). regions: K Florida Keys, S Seattle, C Lake Como, F Florida fresh water.
"""
import deadwood
import grow

# The tiles hold the colour of a leaf in soft light. In the sun a leaf is read brighter and more yellow, because light
# bounces between the leaves several times, and its wax reflects 4 to 5 percent in the blue as well. Set against
# photographs of sunlit crowns next to white sand and concrete.
SUNLIT = {
    grow.conifer: (1.45, 1.30, 1.55),
    grow.palm: (1.35, 1.24, 1.35),
    grow.tufts: (1.20, 1.12, 1.15),
    grow.pads: (1.20, 1.12, 1.15),
}
SUNLIT_LEAVES = (1.50, 1.28, 1.85)

# Cypress of open lakes and dwarf stands: flat top, gnarled limbs, a base 2 m across that is .6 m three metres up.
SQUAT = dict(radius=3.7, base=0.44, shape='umbrella', trunk=0.29, flare=2.5, flare_height=1.05, clumps=36, clump_size=1.0, wobble=0.15, fork=0.78, first_limb=0.45,
             knees=22, moss=34, lean=0.07)

SPECIES = {
    # ---------------------------------------------------------------- Florida Keys
    'red_mangrove': dict(
        regions='K', wet=True, grow=grow.broadleaf, height=5.6, radius=3.2, base=0.12, shape='dome', trunk=0.085, bark='grey', root_bark='root',
        stems=3, stem_spread=0.22, stem_gap=0.25, fork=0.42, clumps=62, clump_size=0.92, tiles=('mangrove_twig', 'mangrove_bough'),
        cards=(17, 12, 4), card_size=(0.82, 0.84, 1.46), twigs=2, leaf_up=0.35, lai=5.0, shell=0.40, extras=(grow.prop_roots,), foot=1.7, flare=0.0,
        rise=0.35, bumps=0.12, gloss=1.25, vary=0.10, variants=((11, 1.0), (12, 0.74), (13, 1.32), (14, 1.0))),
    'black_mangrove': dict(
        regions='K', grow=grow.broadleaf, height=8.2, radius=3.1, base=0.24, shape='oval', shell=0.38, trunk=0.14, bark='furrowed', stems=2,
        stem_spread=0.2, stem_gap=0.2, clumps=50, clump_size=0.95, tiles=('lance_twig', 'lance_bough'), cards=(0, 14, 4),
        card_size=(0.50, 0.84, 1.42), lai=5.0, foot=1.5, vary=0.09, variants=((21, 1.0), (22, 0.78))),
    'gumbo_limbo': dict(
        regions='K', grow=grow.broadleaf, height=10.0, radius=4.9, base=0.32, shape='spreading', shell=0.38, trunk=0.30, bark='copper', clumps=50,
        clump_size=1.15, tiles=('tropic_twig', 'tropic_bough'), cards=(0, 12, 4), card_size=(0.70, 1.04, 1.79), lai=3.6, bumps=0.24, fork=0.3,
        rise=0.2, vary=0.11, variants=((31, 1.0), (32, 0.8))),
    'sea_grape': dict(
        regions='K', grow=grow.broadleaf, height=4.3, radius=3.1, base=0.06, shape='mound', shell=0.38, trunk=0.10, bark='grey', stems=4, stem_spread=0.35,
        stem_gap=0.3, clumps=46, clump_size=0.95, tiles=('seagrape_twig', 'seagrape_bough'), cards=(0, 12, 4), card_size=(0.80, 0.98, 1.50),
        lai=5.5, gloss=1.1, vary=0.10, variants=((41, 1.0), (42, 0.66))),
    'casuarina': dict(
        regions='K', grow=grow.conifer, tint=(0.80, 0.98, 0.95), height=17.0, radius=3.6, base=0.10, shape='oval', trunk=0.20, bark='furrowed', whorl=6, gap=0.62,
        droop=0.02, rise=0.55, hang=-0.25, gaps=0.08, bumps=0.3, tiles=('casuarina', 'casuarina'), hanging=False, stretch=1.22, lai=3.4,
        gloss=0.5, vary=0.09, variants=((51, 1.0), (52, 0.72), (53, 0.88))),
    'coconut_palm': dict(
        regions='K', grow=grow.palm, height=10.5, trunk=0.145, taper=0.28, bulb=0.95, lean=0.17, bark='palm', fronds=30, length=4.6, bend=1.05,
        open=(5, 138), open_power=0.72, kind=0, nuts=9, old=0.55, lai=3.2, gloss=1.3, vary=0.08,
        variants=((61, 1.0), (62, 0.72), (63, 1.25), (64, 0.9))),
    'royal_palm': dict(
        regions='K', grow=grow.palm, height=15.5, trunk=0.23, taper=0.12, bulb=0.35, belly=0.22, lean=0.012, bark='pale', shaft=1.7, fronds=17,
        length=3.9, bend=1.05, open=(8, 116), kind=0, width=1.15, old=0.2, lai=3.0, gloss=1.2, vary=0.06, variants=((71, 1.0), (72, 0.78))),
    'sabal_palm': dict(
        regions='KF', grow=grow.palm, height=8.6, trunk=0.18, taper=0.02, bulb=0.25, lean=0.05, bark='boots', fronds=46, length=2.45, bend=0.70,
        open=(4, 150), open_power=0.70, kind=1, old=0.8, lai=4.5, gloss=1.0, vary=0.07, variants=((81, 1.0), (82, 0.62), (83, 1.3))),
    'bougainvillea': dict(
        regions='KC', grow=grow.shingled, height=2.5, radius=1.75, base=0.02, shape='mound', tiles=('bougainvillea', 'bougainvillea'), leaf_up=0.45,
        cards=(0, 250, 80), card_size=(0.7, 0.92, 1.5), core=0.62, lai=5.0, bumps=0.26, gloss=0.6, vary=0.10, variants=((91, 1.0),)),
    'tropic_shrub': dict(
        regions='KF', grow=grow.shingled, height=2.6, radius=1.9, base=0.0, shape='mound', tiles=('tropic_twig', 'tropic_bough'), leaf_up=0.55,
        cards=(0, 170, 60), card_size=(0.7, 1.05, 1.7), core=0.62, lai=5.5, bumps=0.30, vary=0.14, variants=((101, 1.0), (102, 0.62))),
    'beach_grass': dict(
        regions='K', grow=grow.tufts, height=0.95, radius=0.55, tiles=('dunegrass',), aspect=1.0, cards=(0, 6, 3), lai=1.6, splay=0.25,
        gloss=0.7, vary=0.10, variants=((111, 1.0), (112, 0.7))),
    # ---------------------------------------------------------------- Seattle
    'red_alder': dict(
        regions='S', grow=grow.broadleaf, height=15.5, radius=4.2, base=0.22, shape='oval', shell=0.38, trunk=0.22, bark='plane', clumps=59, clump_size=1.3,
        tiles=('poplar_twig', 'poplar_bough'), cards=(0, 12, 4), card_size=(0.60, 1.17, 2.10), lai=4.6, fork=0.75, first_limb=0.35, rise=0.35,
        tint=(0.80, 0.86, 0.90), bumps=0.22, vary=0.09, variants=((191, 1.0), (192, 0.74))),
    'douglas_fir': dict(
        regions='S', grow=grow.conifer, height=37.0, radius=5.4, base=0.10, shape='cone', trunk=0.46, bark='fir', whorl=6, gap=0.80, droop=0.36,
        rise=0.14, hang=0.12, bumps=0.24, gaps=0.12, tiles=('fir_bough', 'fir_side'), lai=6.0, gloss=0.6, vary=0.09,
        variants=((201, 1.0), (202, 0.72), (203, 1.15))),
    'red_cedar': dict(
        regions='S', grow=grow.conifer, height=29.0, radius=5.0, base=0.03, shape='cone', trunk=0.50, bark='fibre', whorl=7, gap=0.78, droop=0.50,
        rise=0.20, hang=0.10, bumps=0.16, gaps=0.05, tiles=('cedar_bough', 'cedar_side'), lai=6.5, gloss=0.5, vary=0.09,
        variants=((211, 1.0), (212, 0.7))),
    'bigleaf_maple': dict(
        regions='S', grow=grow.broadleaf, height=18.5, radius=7.4, base=0.18, shape='round', shell=0.38, trunk=0.42, bark='furrowed', clumps=71, clump_size=1.85,
        tiles=('maple_twig', 'maple_bough'), cards=(0, 14, 4), card_size=(0.90, 1.58, 2.77), lai=5.5, fork=0.28, bumps=0.2, vary=0.16,
        variants=((221, 1.0), (222, 0.76), (223, 1.12))),
    'madrona': dict(
        regions='S', grow=grow.broadleaf, height=12.5, radius=4.8, base=0.30, shape='vase', shell=0.38, trunk=0.24, bark='copper', stems=2, stem_spread=0.3,
        stem_gap=0.25, clumps=43, clump_size=1.3, tiles=('leather_twig', 'leather_bough'), cards=(0, 12, 4), card_size=(0.70, 1.14, 1.95), lai=3.6,
        bumps=0.28, wobble=0.12, gloss=1.2, vary=0.10, variants=((231, 1.0), (232, 0.75))),
    'lombardy_poplar': dict(
        regions='SC', grow=grow.shingled, height=24.0, radius=1.9, base=0.05, shape='column', trunk=0.34, bark='furrowed', leaf_up=1.0,
        tiles=('poplar_twig', 'poplar_bough'), cards=(0, 360, 110), card_size=(0.6, 1.9, 3.3), core=0.42, lai=6.0, bumps=0.2, sway=0.5, vary=0.09,
        variants=((241, 1.0), (242, 0.75))),
    'weeping_willow': dict(
        regions='SC', grow=grow.willow, height=12.0, radius=6.2, base=0.42, shape='dome', trunk=0.42, bark='furrowed', clumps=26, clump_size=1.4,
        tiles=('', 'willow'), cards=(0, 0, 0), card_size=(0.6, 2.2, 3.2), curtains=130, lai=4.0, twigs=1, vary=0.08,
        variants=((251, 1.0), (252, 0.8))),
    'garden_shrub': dict(
        regions='SC', grow=grow.shingled, height=2.2, radius=1.65, base=0.0, shape='mound', tiles=('leather_twig', 'leather_bough'), leaf_up=0.5,
        cards=(0, 160, 56), card_size=(0.7, 1.0, 1.6), core=0.66, lai=6.0, bumps=0.26, gloss=1.1, vary=0.16, variants=((261, 1.0), (262, 0.62))),
    'bank_shrub': dict(
        regions='SCF', grow=grow.broadleaf, height=3.6, radius=2.4, base=0.03, shape='mound', shell=0.38, trunk=0.05, bark='grey', stems=5, stem_spread=0.3,
        stem_gap=0.2, clumps=34, clump_size=0.85, tiles=('poplar_twig', 'poplar_bough'), cards=(0, 12, 4), card_size=(0.60, 0.84, 1.42), lai=4.5,
        bumps=0.3, vary=0.20, variants=((271, 1.0), (272, 0.7))),
    'lawn_edge': dict(
        regions='SCKF', grow=grow.tufts, height=0.42, radius=0.55, tiles=('lawn',), aspect=1.0, cards=(0, 5, 2), lai=1.5, splay=0.2, sink=0.30,
        gloss=0.7, vary=0.14, variants=((281, 1.0),)),
    'reeds': dict(
        regions='SCF', wet=True, grow=grow.tufts, height=2.15, radius=0.75, tiles=('reeds',), aspect=0.5, cards=(0, 8, 4), lai=3.0, sink=0.10, gloss=0.8,
        vary=0.13, variants=((291, 1.0), (292, 0.78))),
    # ---------------------------------------------------------------- Lake Como
    'italian_cypress': dict(
        regions='C', grow=grow.shingled, height=15.0, radius=1.05, base=0.05, shape='column', trunk=0.22, bark='fibre', leaf_up=1.0,
        tiles=('itcypress', 'itcypress'), cards=(0, 380, 110), card_size=(0.5, 1.05, 2.0), core=0.70, lai=8.0, bumps=0.10, sway=0.35, gloss=0.4,
        vary=0.06, variants=((301, 1.0), (302, 0.7), (303, 1.2))),
    'stone_pine': dict(
        regions='C', grow=grow.broadleaf, height=16.5, radius=6.4, base=0.66, shape='umbrella', shell=0.38, trunk=0.33, bark='pine', clumps=62, clump_size=1.5,
        clump_flat=0.55, lay=0.45, tiles=('pine_twig', 'pine_bough'), cards=(0, 12, 4), card_size=(0.70, 1.17, 2.10), lai=4.0, fork=0.05, first_limb=0.85,
        rise=0.55, leaf_up=0.6, bumps=0.16, gloss=0.6, vary=0.07, variants=((311, 1.0), (312, 0.78))),
    'olive': dict(
        regions='C', grow=grow.broadleaf, height=6.2, radius=3.3, base=0.26, shape='round', shell=0.38, trunk=0.26, bark='furrowed', stems=2, stem_spread=0.28,
        stem_gap=0.15, clumps=43, clump_size=0.95, tiles=('olive_twig', 'olive_bough'), cards=(0, 12, 4), card_size=(0.46, 0.80, 1.38), lai=3.6,
        bumps=0.28, wobble=0.14, gloss=0.8, vary=0.08, variants=((321, 1.0), (322, 0.8))),
    'chestnut': dict(
        regions='C', grow=grow.broadleaf, height=18.0, radius=6.6, base=0.18, shape='round', shell=0.38, trunk=0.45, bark='furrowed', clumps=68, clump_size=1.7,
        tiles=('chestnut_twig', 'chestnut_bough'), cards=(0, 14, 4), card_size=(0.85, 1.44, 2.54), lai=5.5, fork=0.3, bumps=0.2, vary=0.13,
        variants=((331, 1.0), (332, 0.78))),
    'oak': dict(
        regions='CS', grow=grow.broadleaf, height=16.5, radius=6.9, base=0.20, shape='round', shell=0.38, trunk=0.45, bark='furrowed', clumps=71, clump_size=1.65,
        tiles=('oak_twig', 'oak_bough'), cards=(0, 14, 4), card_size=(0.60, 1.38, 2.47), lai=5.2, fork=0.26, bumps=0.24, wobble=0.12, vary=0.14,
        variants=((341, 1.0), (342, 0.75), (343, 1.1))),
    'beech': dict(
        regions='C', grow=grow.broadleaf, height=20.0, radius=6.2, base=0.20, shape='oval', shell=0.38, trunk=0.40, bark='grey', clumps=74, clump_size=1.55,
        tiles=('tropic_twig', 'tropic_bough'), cards=(0, 14, 4), card_size=(0.70, 1.34, 2.39), lai=6.0, fork=0.45, bumps=0.16, tint=(0.96, 0.98, 1.0),
        vary=0.11, variants=((347, 1.0), (348, 0.75))),
    'plane_pollard': dict(
        regions='C', grow=grow.broadleaf, height=6.8, radius=3.1, base=0.42, shape='round', shell=0.38, trunk=0.24, bark='plane', clumps=40, clump_size=1.05,
        tiles=('maple_twig', 'maple_bough'), cards=(0, 12, 4), card_size=(0.80, 0.91, 1.57), lai=5.0, fork=0.02, first_limb=0.92, rise=0.5,
        tint=(1.12, 1.08, 1.0), bumps=0.10, vary=0.08, variants=((349, 1.0), (350, 0.85))),
    'lebanon_cedar': dict(
        regions='C', grow=grow.broadleaf, height=21.0, radius=9.0, base=0.12, shape='spreading', shell=0.30, trunk=0.70, bark='fir', clumps=70,
        clump_size=2.2, clump_flat=0.26, lay=0.75, tiles=('pine_twig', 'pine_bough'), cards=(0, 14, 4), card_size=(0.80, 1.55, 2.70), lai=4.5, fork=0.92,
        first_limb=0.18, rise=0.12, angle=0.7, leaf_up=0.5, tint=(0.80, 0.92, 1.35), gloss=0.6, vary=0.06, variants=((353, 1.0), (354, 0.75))),
    'holm_oak': dict(
        regions='C', grow=grow.broadleaf, height=12.0, radius=5.2, base=0.16, shape='round', shell=0.38, trunk=0.36, bark='furrowed', clumps=68, clump_size=1.35,
        tiles=('liveoak_twig', 'liveoak_bough'), cards=(0, 14, 4), card_size=(0.55, 1.14, 2.02), lai=6.5, fork=0.25, bumps=0.18, vary=0.08,
        variants=((345, 1.0), (346, 0.7))),
    'plane_tree': dict(
        regions='C', grow=grow.broadleaf, height=20.0, radius=7.4, base=0.26, shape='oval', shell=0.38, trunk=0.45, bark='plane', clumps=68, clump_size=1.8,
        tiles=('maple_twig', 'maple_bough'), cards=(0, 14, 4), card_size=(0.90, 1.55, 2.70), lai=4.8, tint=(1.12, 1.08, 1.0), bumps=0.18, vary=0.10,
        variants=((351, 1.0), (352, 0.5))),
    'magnolia': dict(
        regions='C', grow=grow.broadleaf, height=13.0, radius=4.4, base=0.05, shape='oval', shell=0.38, trunk=0.30, bark='grey', clumps=65, clump_size=1.25,
        tiles=('leather_twig', 'leather_bough'), cards=(0, 14, 4), card_size=(0.70, 1.11, 1.87), lai=6.5, gloss=1.4, vary=0.07,
        variants=((361, 1.0), (362, 0.72))),
    'laurel_hedge': dict(
        regions='CSK', grow=grow.shingled, height=2.1, radius=1.0, base=0.0, shape='box', tiles=('hedge', 'hedge'), leaf_up=0.4,
        cards=(0, 210, 64), card_size=(0.62, 0.80, 1.35), core=0.80, lai=8.0, bumps=0.05, gloss=1.1, vary=0.05, variants=((371, 1.0),)),
    'oleander': dict(
        regions='CK', grow=grow.shingled, height=2.8, radius=1.5, base=0.0, shape='mound', tiles=('oleander', 'oleander'), leaf_up=0.6,
        cards=(0, 230, 74), card_size=(0.66, 0.92, 1.5), core=0.60, lai=5.0, bumps=0.22, vary=0.10, variants=((381, 1.0),)),
    # ---------------------------------------------------------------- Florida fresh water
    'bald_cypress': dict(
        regions='F', wet=True, grow=grow.broadleaf, height=17.5, radius=5.2, base=0.36, shape='spreading', shell=0.38, trunk=0.40, bark='fibre', clumps=62, clump_size=1.25,
        clump_flat=0.55, lay=0.35, tiles=('swamp_twig', 'swamp_bough'), cards=(20, 12, 4), card_size=(1.02, 1.11, 1.87), twigs=2, lai=3.6, fork=0.86, first_limb=0.38,
        rise=0.10, angle=0.7, leaf_up=0.15, flutes=(7, 0.30), flare=1.55, flare_height=1.35, foot=2.4, bumps=0.26, knees=16, moss=70,
        extras=(grow.knees, grow.spanish_moss), gloss=0.5, vary=0.12, variants=((401, 1.0), (402, 0.76), (403, 1.18), (404, 0.9), (407, 1.0, dict(SQUAT, height=9.2)),
                  (408, 1.0, dict(SQUAT, height=7.4, radius=3.2, clumps=26)), (409, 1.0, dict(SQUAT, height=11.2, radius=4.3, clumps=46)))),
    'cypress_stump': dict(
        regions='F', wet=True, solid=True, grow=deadwood.stump, height=1.5, trunk=0.33, flare=1.5, flare_height=0.75, flutes=(7, 0.30), bark='silver', jag=0.35, lai=0.4,
        gloss=0.5, vary=0.10, variants=((441, 1.0, dict(tuft=3, tuft_size=0.75, knees=5)), (442, 1.0, dict(height=0.8, trunk=0.40, sawn=True)),
                                        (443, 1.0, dict(height=2.5, trunk=0.30, jag=0.6, knees=3)))),
    'cypress_snag': dict(
        regions='F', wet=True, solid=True, grow=deadwood.snag, height=9.0, trunk=0.27, flare=1.9, flare_height=0.95, flutes=(7, 0.28), bark='silver', jag=0.7, limbs=17,
        moss=9, lai=0.4, gloss=0.5, vary=0.08, variants=((451, 1.0), (452, 1.0, dict(height=6.0, trunk=0.25, limbs=8, moss=3)), (453, 1.0, dict(height=13.0, trunk=0.33, limbs=24)))),
    'cypress_log': dict(
        regions='F', wet=True, solid=True, grow=deadwood.log, length=6.5, trunk=0.26, flare=0.7, tilt=0.03, bark='silver', jag=0.45, limbs=5, lai=0.4, gloss=0.6, vary=0.10,
        variants=((461, 1.0), (462, 1.0, dict(length=4.5, trunk=0.22, tilt=0.06, limbs=3)), (463, 1.0, dict(length=8.6, trunk=0.30, tilt=0.02, limbs=8)))),
    'spatterdock': dict(
        regions='F', wet=True, grow=grow.tufts, height=0.62, radius=0.95, tiles=('spatterdock',), aspect=1.0, cards=(0, 9, 4), lai=2.2, sink=0.16, splay=0.12, sway=0.3,
        gloss=1.3, vary=0.10, variants=((471, 1.0), (472, 0.8))),
    'pickerelweed': dict(
        regions='F', wet=True, grow=grow.tufts, height=0.85, radius=0.75, tiles=('pickerel',), aspect=1.0, cards=(0, 8, 4), lai=2.2, sink=0.10, splay=0.12, sway=0.45,
        gloss=1.2, vary=0.09, variants=((481, 1.0), (482, 0.8))),
    'royal_fern': dict(
        regions='F', grow=grow.tufts, height=1.1, radius=0.55, tiles=('fern',), aspect=1.0, cards=(0, 7, 3), lai=1.8, sink=0.04, splay=0.35, sway=0.6,
        gloss=0.6, vary=0.10, variants=((491, 1.0), (492, 0.75))),
    'slash_pine': dict(
        regions='F', grow=grow.broadleaf, height=20.0, radius=4.0, base=0.62, shape='round', shell=0.38, trunk=0.24, bark='pine', clumps=40, clump_size=1.15,
        clump_flat=0.75, tiles=('pine_twig', 'pine_bough'), cards=(0, 12, 4), card_size=(0.70, 1.07, 1.87), lai=2.4, fork=0.9, first_limb=0.7,
        rise=0.25, leaf_up=0.6, bumps=0.3, tint=(1.12, 1.12, 1.0), gloss=0.7, vary=0.07, variants=((405, 1.0), (406, 0.75))),
    'live_oak': dict(
        regions='F', grow=grow.broadleaf, height=12.5, radius=9.2, base=0.16, shape='spreading', shell=0.38, trunk=0.62, bark='furrowed', clumps=99, clump_size=1.6,
        tiles=('liveoak_twig', 'liveoak_bough'), cards=(0, 12, 4), card_size=(0.55, 1.28, 2.24), lai=5.0, fork=0.14, rise=0.12, angle=0.8, bumps=0.2,
        wobble=0.13, moss=110, moss_size=1.2, extras=(grow.spanish_moss,), gloss=0.9, vary=0.08, variants=((411, 1.0), (412, 0.72))),
    'water_lily': dict(
        regions='FC', wet=True, grow=grow.pads, height=0.05, radius=1.7, cards=(0, 5, 2), card_size=(0, 1.5, 2.6), lai=1.0, gloss=1.6, vary=0.08,
        variants=((421, 1.0),)),
    'sawgrass': dict(
        regions='F', wet=True, grow=grow.tufts, height=1.9, radius=0.8, tiles=('sawgrass',), aspect=0.5, cards=(0, 8, 4), lai=2.4, sink=0.08, splay=0.24,
        gloss=0.7, vary=0.10, variants=((431, 1.0), (432, 0.75))),
}

BARKS = ['grey', 'root', 'furrowed', 'copper', 'palm', 'pale', 'boots', 'fir', 'fibre', 'pine', 'plane', 'shaft', 'nut', 'dark', 'silver']
