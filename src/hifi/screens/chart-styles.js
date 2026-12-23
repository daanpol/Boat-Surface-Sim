// Chart colours of the plotters. water runs from the shallowest band to water
// deeper than the last contour. road: of a bridge, where it differs from land.
// Read off photographs and screen captures of the devices, slightly darker,
// because the game adds the glare of the glass.
const day={
  garmin:{water:['#2aa3ee','#4db6f5','#78c9f9','#99d7fb','#b8e3fc','#d2edfc','#eaf5fb'],land:'#f1de86',flat:'#97bf45',coast:'#3a3a2c',
    contour:'rgba(52,84,124,.5)',text:'#1c2a68',name:'#1d222b',halo:'rgba(255,255,255,.75)',route:'#e312dd',leg:'#f03bea',track:'#2a3560',
    fence:'#c02fb4',mark:'#ff7a1a',edge:'#23180d',gate:'rgba(120,40,120,.75)',ship:'#3a4048',deck:'#dfe4e8',line:'#12161c',cog:'#12161c',ring:'rgba(40,60,90,.45)',grid:'rgba(60,90,130,.28)'},
  raymarine:{water:['#4a9fd9','#62b0e2','#7bc0ea','#8dcbef','#9cd3f2','#abdaf5','#b8e1f7'],land:'#dcb891',flat:'#84b98a',coast:'#4c3c2c',
    contour:'rgba(26,74,122,.45)',text:'#14365e',name:'#2a2018',halo:'rgba(255,255,255,.55)',route:'#1a1d22',leg:'#c0161c',track:'#1f4a1c',
    fence:'#b5288f',mark:'#ff7d1f',edge:'#20160d',gate:'rgba(20,24,30,.6)',ship:'#101317',deck:'#101317',line:'#101317',cog:'#0b7a2a',ring:'rgba(20,50,90,.45)',grid:'rgba(30,70,120,.25)'},
  simrad:{water:['#6fb4e8','#8cc7ef','#a7d6f4','#bee2f8','#d3ecfa','#e4f4fc','#f3fafe'],land:'#f8e994',flat:'#98cd96',coast:'#2b2a1f',
    contour:'rgba(44,66,98,.55)',text:'#1d2b3a',name:'#20262c',halo:'rgba(255,255,255,.7)',route:'#22262b',leg:'#d1249a',track:'#c22f2f',
    fence:'#b43aa0',mark:'#ff7d1f',edge:'#20160d',gate:'rgba(20,24,30,.6)',ship:'#14181c',deck:'#ffffff',line:'#14181c',cog:'#14181c',ring:'rgba(40,60,90,.4)',grid:'rgba(50,80,120,.25)'},
  seadoo:{water:['#2f9bf0','#4dabf4','#6bbcf7','#86caf9','#9bd5fb','#addefc','#bfe7fd'],land:'#a6cc48',road:'#eef0ee',flat:'#8cc06a',coast:'#5c7722',
    contour:'rgba(24,64,112,.4)',text:'#1f3b5c',name:'#26323a',halo:'rgba(255,255,255,.65)',route:'#ffffff',leg:'#ffc400',track:'#ffffff',
    fence:'#8f4fc4',mark:'#ff7a1a',edge:'#1d2226',gate:'rgba(255,255,255,.75)',disc:'#ffffff',ship:'#ffc21a',deck:'#ffffff',line:'#26323a',cog:'#26323a',ring:'rgba(30,60,100,.35)',grid:'rgba(255,255,255,.35)'}
};
const night={
  garmin:{water:['#0f4166','#0e3858','#0c304c','#0b2840','#092236','#081c2c','#071724'],land:'#4a431f',flat:'#2f3f17',coast:'#8a8255',
    contour:'rgba(110,150,185,.28)',text:'#6f8fae',name:'#a9a588',halo:'rgba(4,8,12,.7)',route:'#8f1c8b',leg:'#c13abb',track:'#6e86b8',
    fence:'#6f2a69',mark:'#b3561a',edge:'#050607',gate:'rgba(170,90,170,.6)',ship:'#b9c2c9',deck:'#20262c',line:'#a9b4bd',cog:'#a9b4bd',ring:'rgba(120,150,180,.3)',grid:'rgba(110,150,185,.18)'},
  raymarine:{water:['#123a5c','#113450','#0f2d46','#0d273d','#0b2134','#0a1c2c','#081724'],land:'#47352a',flat:'#253a2a',coast:'#8a7260',
    contour:'rgba(110,150,185,.26)',text:'#6d8cab',name:'#a4917f',halo:'rgba(4,8,12,.6)',route:'#8d979f',leg:'#b52a2a',track:'#4d8a48',
    fence:'#6d2a5b',mark:'#b3561a',edge:'#050607',gate:'rgba(150,160,170,.5)',ship:'#c3cbd1',deck:'#c3cbd1',line:'#aab4bc',cog:'#3f9f58',ring:'rgba(120,150,180,.28)',grid:'rgba(110,150,185,.18)'},
  simrad:{water:['#17405f','#143852','#123047','#0f293d','#0d2333','#0b1d2a','#091722'],land:'#4b4520',flat:'#28402a',coast:'#8f8757',
    contour:'rgba(120,155,185,.28)',text:'#7690a8',name:'#a8a384',halo:'rgba(4,8,12,.65)',route:'#8d979f',leg:'#b03a86',track:'#a53a3a',
    fence:'#6d2f62',mark:'#b3561a',edge:'#050607',gate:'rgba(150,160,170,.5)',ship:'#c9d0d5',deck:'#1c2126',line:'#aab4bc',cog:'#aab4bc',ring:'rgba(120,150,180,.28)',grid:'rgba(110,150,185,.18)'},
  seadoo:{water:['#14507f','#12466f','#103d61','#0e3555','#0c2d49','#0b273f','#092136'],land:'#46571f',road:'#5d666c',flat:'#334e2a',coast:'#8ea257',
    contour:'rgba(130,170,205,.26)',text:'#86a6c4',name:'#b4c0a0',halo:'rgba(4,10,16,.6)',route:'#aeb9c2',leg:'#c99a12',track:'#9fb2c2',
    fence:'#5f3f86',mark:'#b3561a',edge:'#050607',gate:'rgba(200,210,220,.5)',disc:'#c3ccd3',ship:'#c98f00',deck:'#1a2028',line:'#b8c3cb',cog:'#b8c3cb',ring:'rgba(130,160,190,.3)',grid:'rgba(130,170,205,.18)'}
};
const named=(set,mode)=>Object.fromEntries(Object.entries(set).map(([name,look])=>[name,{key:name+' '+mode,...look}]));
export const chartStyles={day:named(day,'day'),night:named(night,'night')};
