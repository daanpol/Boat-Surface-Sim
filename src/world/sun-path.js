// Where the sun stands over a real place. Low accuracy theory of Meeus as used
// by NOAA, about 0.01 degrees, with refraction. Pure.
const rad=Math.PI/180,sin=x=>Math.sin(x*rad),cos=x=>Math.cos(x*rad);

// time: milliseconds UTC. Returns degrees: azimuth clockwise from true north,
// elevation as seen through the air, declination.
export function solarPosition(time,lat,lon){
  const days=(time-Date.UTC(2000,0,1,12))/864e5,T=days/36525;
  const L=(280.46646+T*(36000.76983+T*.0003032))%360,M=357.52911+T*(35999.05029-.0001537*T);
  const e=.016708634-T*(.000042037+.0000001267*T);
  const centre=sin(M)*(1.914602-T*(.004817+.000014*T))+sin(2*M)*(.019993-.000101*T)+sin(3*M)*.000289;
  const node=125.04-1934.136*T,apparent=L+centre-.00569-.00478*sin(node);
  const tilt=23+(26+(21.448-T*(46.815+T*(.00059-T*.001813)))/60)/60+.00256*cos(node);
  const declination=Math.asin(sin(tilt)*sin(apparent))/rad;
  const y=Math.tan(tilt*rad/2)**2;
  const equation=4/rad*(y*sin(2*L)-2*e*sin(M)+4*e*y*sin(M)*cos(2*L)-.5*y*y*sin(4*L)-1.25*e*e*sin(2*M));
  const minutes=(time/6e4)%1440,angle=(minutes+equation+4*lon)/4-180;
  const height=Math.asin(sin(lat)*sin(declination)+cos(lat)*cos(declination)*cos(angle))/rad;
  const azimuth=(Math.atan2(sin(angle),cos(angle)*sin(lat)-Math.tan(declination*rad)*cos(lat))/rad+540)%360;
  const refraction=height<-1.5?0:1.02/Math.tan((height+10.3/(height+5.11))*rad)/60;
  return {azimuth,elevation:height+refraction,declination};
}

// Clock of one day at one place: local time in hours to the direction of the
// sun in the axes of the world. `zone` is the offset of the clock from UTC,
// `north` the bearing of the z axis of the map (grid convergence), in degrees.
export function sunPath({lat,lon,day,zone,north=0}){
  const midnight=Date.parse(day+'T00:00:00Z')-zone*36e5;
  if(!Number.isFinite(midnight+lat+lon))throw Error('A sun path needs lat, lon, day and zone');
  return hour=>{
    const s=solarPosition(midnight+hour*36e5,lat,lon);
    return {azimuth:(s.azimuth-north)*rad,elevation:s.elevation*rad};
  };
}
