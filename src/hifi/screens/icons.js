// Line icons for soft keys and status bars, from the icon set of the simulator.
import {House,MapPin,Info,LifeBuoy,Navigation,Navigation2,Ellipsis,Fuel,Waves,Settings,Map as MapIcon,Route,Users,Crosshair,Bluetooth,
  Volume2,Signal,LayoutGrid,Menu,Thermometer,Play,Check,PanelTop,Radar,Plus,Minus,ListTree,Gauge,BatteryMedium,ChevronLeft,ChevronRight,ShipWheel,TextAlignJustify} from 'lucide';
const nodes={home:House,pin:MapPin,info:Info,sos:LifeBuoy,send:Navigation,north:Navigation2,more:Ellipsis,fuel:Fuel,waves:Waves,gear:Settings,map:MapIcon,
  route:Route,users:Users,target:Crosshair,bluetooth:Bluetooth,volume:Volume2,signal:Signal,grid:LayoutGrid,menu:Menu,temperature:Thermometer,play:Play,check:Check,
  bars:PanelTop,radar:Radar,plus:Plus,minus:Minus,list:ListTree,gauge:Gauge,battery:BatteryMedium,left:ChevronLeft,right:ChevronRight,wheel:ShipWheel,lines:TextAlignJustify};
const paths=new Map();
function pathOf(name){
  if(!paths.has(name)){
    const p=new Path2D();
    for(const [tag,a] of nodes[name]){
      if(tag==='path')p.addPath(new Path2D(a.d));
      else if(tag==='circle'){p.moveTo(+a.cx+ +a.r,+a.cy);p.arc(+a.cx,+a.cy,+a.r,0,7)}
      else if(tag==='rect')p.roundRect(+a.x,+a.y,+a.width,+a.height,+(a.rx??0));
      else if(tag==='line'){p.moveTo(+a.x1,+a.y1);p.lineTo(+a.x2,+a.y2)}
      else if(tag==='polyline'||tag==='polygon')p.addPath(new Path2D('M'+a.points+(tag==='polygon'?'z':'')));
    }
    paths.set(name,p);
  }
  return paths.get(name);
}
// Centred on x, y. size is the height of the 24 unit grid in pixels.
export function icon(g,name,x,y,size,color,{width=2,fill=false}={}){
  g.save();g.translate(x-size/2,y-size/2);g.scale(size/24,size/24);
  g.strokeStyle=g.fillStyle=color;g.lineWidth=width;g.lineCap=g.lineJoin='round';
  if(fill)g.fill(pathOf(name));
  g.stroke(pathOf(name));
  g.restore();
}
