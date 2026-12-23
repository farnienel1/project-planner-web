import sys,re
for f in sys.argv[1:]:
    t=open(f).read(); n=len(re.findall('(?m)^<<<<<<< ',t))
    t=re.sub(r'(?m)^(<<<<<<< .*|=======|>>>>>>> .*)\n','',t); open(f,'w').write(t); print(f,n)
