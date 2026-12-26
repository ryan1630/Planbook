import os,json,sqlite3,secrets,time,subprocess,threading,hashlib,io,zipfile
from pathlib import Path
from fastapi import FastAPI,Request,HTTPException
from fastapi.responses import FileResponse,JSONResponse
from starlette.concurrency import run_in_threadpool
os.umask(0o077)
root=Path(__file__).resolve().parent
home=Path(os.getenv('PB_HOME','/var/lib/planbook3'))
home.mkdir(parents=True,exist_ok=True)
dbfile=home/'cloud.sqlite'
def connect():
 return sqlite3.connect(dbfile,timeout=20)
with connect() as db:
 db.executescript("""CREATE TABLE IF NOT EXISTS books(id TEXT PRIMARY KEY,meta TEXT,history TEXT,raw BLOB,engine TEXT);
 CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,expiry INTEGER);""")
app=FastAPI(docs_url=None,redoc_url=None,openapi_url=None)
gate=threading.BoundedSemaphore(2)
attempts=[]
recovery_attempts=[]
def fail(reason,status=400):
 raise HTTPException(status,reason)
def process(db,action,b,raw):
 if action=='list':
  return [dict(json.loads(m),published=visible(json.loads(m)),id=i,history=json.loads(h)) for i,m,h in db.execute('select id,meta,history from books order by rowid desc')]
 if action=='upload':
  if not raw or len(raw)>20000000:fail('文件为空或超过20 MB')
  try:
   with zipfile.ZipFile(io.BytesIO(raw)) as z:
    if len(z.infolist())>300 or sum(x.file_size for x in z.infolist())>180000000 or 'xl/workbook.xml' not in z.namelist():fail('只支持标准 xlsx 文件')
  except zipfile.BadZipFile:fail('请上传未加密的 xlsx')
  if not gate.acquire(False):fail('正在处理其他文件，请稍后重试',429)
  try:
   r=subprocess.run(['node','--max-old-space-size=384',str(root/'engine.js'),'parse','0'],input=raw,capture_output=True,timeout=60)
   if r.returncode:fail('未匹配专用产品或原表校验失败。请核对清单和原版 Excel，不会转入通用试算。')
   t=json.loads(r.stdout)
  finally:gate.release()
  k=t.get('kind','d')
  name,typ,group=types[k]
  def field(x,default):return str(b.get(x,'')).strip()[:100] or default
  meta=dict(name=name or t.get('title'),company='大家人寿' if k!='g' else field('company','待分类'),typ=typ,group=group,channel=field('channel','未指定'),version=field('version',time.strftime('%Y-%m-%d')),file=field('file','未命名'),table={x:t[x] for x in ['kind','init','labels','title','info','sheet'] if x in t})
  if b.get("private"):meta["published"]=False
  i=secrets.token_hex(12)
  db.execute('insert into books values(?,?,?,?,?)',(i,json.dumps(meta,ensure_ascii=False),'[]',raw,json.dumps(t,ensure_ascii=False,separators=(',',':'))))
  return dict(id=i,special=name)
 i=b.get('id')
 if action=='publish':
  if type(b.get('published')) is not bool:fail('请选择发布状态')
  db.execute('begin immediate')
  row=db.execute('select meta from books where id=?',(i,)).fetchone()
  if not row:fail('记录不存在')
  m=json.loads(row[0])
  m['published']=b['published']
  if m['published'] and not visible(m):fail('产品类型无法发布')
  db.execute('update books set meta=? where id=?',(json.dumps(m,ensure_ascii=False),i))
  return {'published':visible(m)}
 if action=='recognize':
  old=db.execute('select meta,raw from books where id=?',(i,)).fetchone()
  if not old:fail('原表不存在')
  m=json.loads(old[0])
  opts=dict(file=m['file'],channel=m['channel'],version=m['version']+' · 专用',private=True)
  r=process(db,'upload',opts,old[1])
  if 'id' not in r:fail('未匹配专用产品，原表已保留，请检查是否为完整计算器。')
  return r
 if action=='calc':
  meta=db.execute('select meta from books where id=?',(i,)).fetchone()
  if not meta:fail('产品不存在')
  m=json.loads(meta[0])
  if m['table'].get('kind')=='g' or m.get('draft'):fail('草稿需先完成适配')
  row=db.execute('select engine from books where id=?',(i,)).fetchone()
  if not row:fail('产品已移除，请刷新页面')
  if not gate.acquire(False):fail('正在计算，请稍后重试',429)
  try:
   r=subprocess.run(['node',str(root/'engine.js'),'calc'],input=(row[0]+'\n'+json.dumps(b['state'])).encode(),capture_output=True,timeout=12)
   if r.returncode:fail('请核对年龄、交费期和保费')
   return json.loads(r.stdout)
  finally:gate.release()
 db.execute('begin immediate')
 row=db.execute('select history from books where id=?',(i,)).fetchone()
 if not row:fail('记录不存在')
 if action=='remove':db.execute('delete from books where id=?',(i,))
 elif action=='save':db.execute('update books set history=? where id=?',(json.dumps([b['state']]+json.loads(row[0])[:9]),i))
 else:fail('无效操作')
 return {}
types={'v':('佑享一生','养老年金','普通'),'e':('恒兴','两全','普通'),'x':('欣享年年','养老年金','普通'),'z':('久安99','终身寿险','普通'),'d':('鸿享一生','年金','分红'),'h':('鸿福优选','终身寿险','分红'),'c':('鸿享长盈','年金','分红'),'f':('悦享年年','年金','普通'),'u':('悠享泰','两全','万能'),'j':('传家金福','终身寿险','普通'),'l':('佑享长乐','养老年金','普通'),'p':('鸿裕相伴','养老年金','分红'),'y':('悦享年丰','年金','普通'),'g':('','通用原表','未分类')}
@app.middleware('http')
async def headers(req,call):
 res=await call(req)
 res.headers.update({'Cache-Control':'no-store','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'})
 return res
import asyncio
from fastapi.responses import Response
def encode(p):
 salt=secrets.token_bytes(16)
 return salt.hex()+':'+hashlib.scrypt(p,salt=salt,n=32768,r=8,p=3,maxmem=67108864).hex()
def matches(p,stored):
 if not stored:return False
 salt,d=stored.split(':')
 return secrets.compare_digest(d,hashlib.scrypt(p,salt=bytes.fromhex(salt),n=32768,r=8,p=3,maxmem=67108864).hex())
legacy=home/'password'
with connect() as db:
 db.execute('create table if not exists credentials(role text primary key, value text)')
 db.execute('create table if not exists operators(token text primary key)')
 if not db.execute("select 1 from credentials where role='admin'").fetchone():
  pw=legacy.read_bytes().strip()
  if len(pw)<20:raise RuntimeError('Invalid initial password')
  db.execute("insert into credentials values('admin',?)",(encode(pw),))
  db.execute('delete from sessions')
  del pw
images={}
import zlib
def valid_png(data):
 pos=8
 while pos+12<=len(data):
  size=int.from_bytes(data[pos:pos+4],'big')
  end=pos+8+size
  tag=data[pos+4:pos+8]
  if end+4>len(data) or zlib.crc32(data[pos+4:end])!=int.from_bytes(data[end:end+4],'big'):return False
  if tag==b'IEND':return size==0 and end+4==len(data)
  pos=end+4
 return False
public_hits={'png':[], 'calc':[]}
def visible(meta):
 k=meta['table'].get('kind','d')
 return not meta.get("draft") and k!='g' and k in types and meta.get('published',k!='g') is True
def catalog(db):
 result=[]
 for i,m in db.execute('select id,meta from books order by rowid desc'):
  m=json.loads(m)
  if not visible(m):continue
  k=m['table'].get('kind','d')
  name,typ,group=types[k]
  result.append(dict(id=i,name=name,typ=typ,group=group,channel=m['channel'],version=m['version'],company='大家人寿',history=[],table=dict(kind=k,init=dict(age=40,sex=2 if k=='e' else 1,term=5 if k=='e' else 3,span=8,prem=1000000 if k=='j' else 100000,actual=3))))
 return result
@app.get('/planbook/picture/{name}.png')
async def picture(name:str):
 entry=images.get(name)
 if not entry or entry[0]<=time.time():fail('图片已过期，请重新生成',404)
 return Response(entry[1],media_type='image/png')
@app.get('/planbook/admin/')
@app.get('/planbook/')
async def page():return FileResponse(root/'index.html')
@app.post('/planbook/api/{action}')
async def api(action:str,request:Request):
 if request.headers.get('x-planbook')!='3':fail('请求被拒绝',403)
 admin=request.headers.get('x-view')=='admin'
 if action not in ('upload','list','calc','remove','recognize','publish','png','password','reset','login','logout','save'):fail('仅支持专用演算',404)
 if not admin and action not in ('list','calc','png'):fail('请登录产品管理',403)
 if not admin and action in public_hits:
  hits=public_hits[action]
  hits[:]=[t for t in hits if time.monotonic()-t<60]
  if len(hits)>=(30 if action=='png' else 240):fail('请求过多，请稍后重试',429)
  hits.append(time.monotonic())
 cookie='pbadmin'
 digest=hashlib.sha256(request.cookies.get(cookie,'').encode()).hexdigest()
 limit=20000000 if action in ('upload','png','draft') else 16000
 if not 0<int(request.headers.get('content-length','0'))<=limit:fail('请求大小超限')
 data=await request.body()
 now=time.time()
 with connect() as db:
  if admin and action not in ('login','reset'):
   if not db.execute('select 1 from sessions where token=? and expiry>?',(digest,now)).fetchone():fail('请登录',401)
   if admin and not db.execute('select 1 from operators where token=?',(digest,)).fetchone():fail('请登录管理后台',401)
  if action=='logout':
   db.execute('delete from sessions where token=?',(digest,))
   res=JSONResponse({});res.delete_cookie(cookie,path='/planbook/');return res
  if action in ('login','password','reset'):
   recovery=action=='reset'
   bucket=recovery_attempts if recovery else attempts
   bucket[:]=[t for t in bucket if now-t<60]
   if len(bucket)>=8:fail('请一分钟后再试',429)
   creds=dict(db.execute('select role,value from credentials'))
   if action!='login':
    try:
     fields=json.loads(data)
     old=fields['old'].encode()
     new=fields['new'].encode()
    except (ValueError,KeyError,TypeError,AttributeError):fail('请检查输入')
    master=(root/'recovery.hash').read_text().strip()
    if not matches(old,master if recovery else creds['admin']):
     bucket.append(now);fail('超级密码错误' if recovery else '原管理密码错误')
    if matches(new,master):fail('请另选管理密码')
    if recovery:attempts.clear()

    if not 12<=len(fields['new'])<=128 or not fields['new'].strip():fail('新密码需12至128个字符')
    if any(matches(new,x) for x in creds.values()):fail('请设置与现有密码不同的新密码')
    db.execute("insert or replace into credentials values('admin',?)",(encode(new),))
    db.execute('delete from sessions');db.execute('delete from operators');images.clear()
    return {}
   if not matches(data,creds['admin']):
    attempts.append(now);fail('密码错误',401)
   token=secrets.token_urlsafe(32)
   sig=hashlib.sha256(token.encode()).hexdigest()
   db.execute('delete from sessions where expiry<=?',(now,))
   db.execute('delete from operators where token not in (select token from sessions)')
   db.execute('insert into sessions values(?,?)',(sig,now+28800))
   if admin:db.execute('insert into operators values(?)',(sig,))
   secure=request.headers.get('x-forwarded-proto')=='https' or request.url.scheme=='https'
   res=JSONResponse({});res.set_cookie(cookie,token,httponly=True,samesite='strict',secure=secure,path='/planbook/',max_age=28800)
   return res
  if action=='png':
   if not data.startswith(bytes.fromhex('89504e470d0a1a0a0000000d49484452')) or not valid_png(data):fail('图片无效')
   while images and sum(len(x[1]) for x in images.values())+len(data)>96000000:images.pop(next(iter(images)))
   name=secrets.token_urlsafe(32)
   images[name]=(now+600,data)
   asyncio.get_running_loop().call_later(600,images.pop,name,None)
   return {'url':'/planbook/picture/'+name+'.png'}
 def execute():
  with connect() as con:
   if action=='upload':
    import urllib.parse
    opts=json.loads(urllib.parse.unquote(request.headers['x-meta']))
    return process(con,action,opts,data)
   if not admin and action=='list':return catalog(con)
   try:params=json.loads(data)
   except ValueError:fail('参数错误')
   if not admin:
    if not isinstance(params,dict) or not isinstance(params.get('id'),str) or not isinstance(params.get('state'),dict):fail('参数错误')
    row=con.execute('select meta from books where id=?',(params['id'],)).fetchone()
    if not row or not visible(json.loads(row[0])):fail('产品未开放',404)
   return process(con,action,params,None)
 return await run_in_threadpool(execute)
