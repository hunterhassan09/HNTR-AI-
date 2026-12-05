import numpy as np
from scipy.optimize import milp,LinearConstraint,Bounds
cap={'p1':260e3,'p2':140e3,'p3':90e3};dem=[120e3,80e3,70e3,55e3,40e3,45e3]
km={'p1':[55,85,230,120,120,400],'p2':[230,200,45,200,140,560],'p3':[110,85,140,150,70,420]}
for fuel in [1,1.4]:
  S=list(cap);n=len(S)*6*2+6;c=np.zeros(n);integ=np.zeros(n);A=[];lo=[];hi=[]
  ix=lambda s,k:(S.index(s)*6+k)*2
  for s in S:
    for k in range(6):
      c[ix(s,k)]=.12;c[ix(s,k)+1]=1500+km[s][k]*2*28*fuel;integ[ix(s,k)+1]=1
      a=np.zeros(n);a[ix(s,k)]=1;a[ix(s,k)+1]=-9000;A.append(a);lo.append(-np.inf);hi.append(0)
  for k in range(6): c[36+k]=40
  for s in S:
    a=np.zeros(n);[a.__setitem__(ix(s,k),1) for k in range(6)];A.append(a);lo.append(-np.inf);hi.append(cap[s])
  for k in range(6):
    a=np.zeros(n);[a.__setitem__(ix(s,k),1) for s in S];a[36+k]=1;A.append(a);lo.append(dem[k]);hi.append(np.inf)
  r=milp(c,constraints=LinearConstraint(np.array(A),lo,hi),bounds=Bounds(0,np.inf),integrality=integ)
  print(fuel,r.fun,sum(round(r.x[i]) for i in range(1,36,2)))
