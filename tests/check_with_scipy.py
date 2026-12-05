import json,numpy as np
from scipy.optimize import milp,LinearConstraint,Bounds
d=json.load(open('t.json'));bad=0
for k,p in enumerate(d):
    n=p['n'];A=[];lo=[];hi=[]
    for r in p['rows']:
        a=np.zeros(n)
        for j,v in r['a'].items():a[int(j)]=v
        A.append(a);b=r['b']
        lo.append(-np.inf if r['op']=='<=' else b);hi.append(np.inf if r['op']=='>=' else b)
    integ=np.zeros(n);integ[p['ints']]=1
    res=milp(np.array(p['c']),constraints=LinearConstraint(np.array(A),lo,hi),bounds=Bounds(0,p['ub']),integrality=integ)
    s='optimal' if res.status==0 else ('infeasible' if res.status==2 else str(res.status))
    ok=(s==p['status']) and (s!='optimal' or abs(res.fun-p['z'])<1e-4*max(1,abs(res.fun)))
    if not ok: bad+=1;print(k,s,p['status'],res.fun,p.get('z'))
print('cases',len(d),'bad',bad,'feasible',sum(1 for p in d if p['status']=='optimal'))
