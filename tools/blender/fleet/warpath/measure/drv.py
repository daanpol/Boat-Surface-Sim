from cv import *
C={'145d':('apache-145',60,400,1900/360),'387d':('apache-387',560,880,1900/540),'445c':('apache-445',960,0,1900/800),'445a':('apache-445',400,0,1900/700),'439a':('apache-439',620,60,1900/720),'439':('apache-439',0,0,1/1.024)}
def tri(name,*m):
    A=np.zeros((3,3)); b=np.zeros(3); o=[]
    for c,X,Y in m:
        k,x0,y0,s=C[c]; uv=np.array([[x0+X/s,y0+Y/s]]); e,d=eye(k),ray(k,uv)[0]; M=np.eye(3)-np.outer(d,d); w=(CAM[k]['f']/2)**2; A+=M*w; b+=M@e*w; o.append((k,uv[0]))
    P=np.linalg.solve(A,b); err=[round(float(np.linalg.norm(project(k,P[None])[0]-uv)),1) for k,uv in o]
    print(f'{name:22}',P.round(3),'px error',err); return P
a=tri('tie nut port',('145d',627,690),('445c',195,95),('439',433,392)); b=tri('tie nut stbd',('145d',607,1652),('445c',945,265),('439',599,430))
print('  spacing',np.linalg.norm(a-b).round(3))
a=tri('tie nut port 439 445',('445c',195,95),('439',433,392)); b=tri('tie nut stbd 439 445',('445c',945,265),('439',599,430)); print('  spacing',np.linalg.norm(a-b).round(3))
a=tri('prop nut port',('445c',845,1730),('439',172,941)); b=tri('prop nut stbd',('445c',1605,1740),('439',288,1105)); print('  spacing',np.linalg.norm(a-b).round(3))
s=tri('swivel cap stbd',('387d',1322,460),('439a',1195,1045)); 
k,x0,y0,q=C['387d']
P=on_plane(k,np.array([[x0+688/q,y0+243/q],[x0+1322/q,y0+460/q]]),1,s[1]); print('caps on the plane y=%.3f'%s[1],P.round(3).tolist())
tri('badge port gimbal',('445a',725,520),('439a',590,1035),('387d',660,325)); tri('badge stbd gimbal',('439a',1125,1135),('387d',1290,545))
