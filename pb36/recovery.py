import getpass,hashlib,secrets,sys,os,tempfile,warnings
from pathlib import Path
warnings.simplefilter("error",getpass.GetPassWarning)
def derive(p,s):
 return hashlib.scrypt(p.encode(),salt=s,n=32768,r=8,p=3,maxmem=67108864).hex()
def write_key(path,p):
 salt=secrets.token_bytes(16)
 value=salt.hex()+':'+derive(p,salt)
 with tempfile.NamedTemporaryFile(dir=path.parent,mode='w',delete=False) as f:
  f.write(value)
 os.replace(f.name,path)
if __name__=='__main__':
 if os.getuid()!=0:sys.exit('请使用 sudo')
 target=Path('/opt/planbook3/recovery.hash')
 if len(sys.argv)==2 and sys.argv[1]=='stage':target=Path('recovery.hash')
 p=getpass.getpass('设置超级密码（至少 20 位，输入不显示）：')
 if not 20<=len(p)<=128 or not p.strip():sys.exit('需 20 至 128 个字符')
 if p!=getpass.getpass('再次输入超级密码：'):sys.exit('输入不一致，未更改')
 write_key(target,p)
 if target.is_absolute():
  import subprocess
  subprocess.run(['chown','--reference=/var/lib/planbook3/cloud.sqlite',str(target)],check=True)
 print('已保存超级密码校验值')
