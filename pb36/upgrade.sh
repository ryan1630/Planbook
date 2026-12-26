#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
app=/opt/planbook3
home=/var/lib/planbook3
[ "$(id -u)" = 0 ] || exit 1
test -s "$home/cloud.sqlite"
test -s "$app/server.py"
test -s "$app/index.html"
/usr/bin/python3 -c 'import ast;ast.parse(open("server.py").read())'
/usr/bin/node --check engine.js
trap 'rm -f recovery.hash' EXIT
if [ ! -s "$app/recovery.hash" ]; then /usr/bin/python3 -I recovery.py stage;fi
dir=$(mktemp -d /var/backups/planbook36.XXXXXXXX)
echo "Backup: $dir"
cp -a "$app" "$dir/app"
systemctl stop planbook3
rollback(){
 systemctl stop planbook3 || true
 cp -a "$dir/app/." "$app/"
 if [ -f "$dir/data/password" ];then cp -a "$dir/data/password" "$home/password";fi
 systemctl start planbook3 || true
 echo "升级失败，已尝试恢复旧程序。备份目录 $dir"
}
trap rollback ERR
cp -a "$home" "$dir/data"
/usr/bin/python3 - "$dir/data/cloud.sqlite" <<'PY'
import sqlite3,sys
with sqlite3.connect(sys.argv[1]) as db:
 if db.execute("pragma integrity_check").fetchone()[0]!="ok":raise RuntimeError('Backup invalid')
 print("已备份演算表",db.execute("select count(*) from books").fetchone()[0],"份")
PY
[ ! -s recovery.hash ] || install -m 600 -o "$(stat -c %u "$home/cloud.sqlite")" recovery.hash "$app/recovery.hash"
install -m 644 recovery.py server.py index.html engine.js backup.sh "$app/"
systemctl start planbook3
/usr/bin/python3 - <<'PY'
import urllib.request,time
for _ in range(25):
 try:
  for sub in ('','admin/'):
   if b'V3.6' not in urllib.request.urlopen('http://127.0.0.1:8096/planbook/'+sub,timeout=3).read():raise RuntimeError()
  break
 except Exception:time.sleep(1)
else:raise RuntimeError('Startup failed')
PY
if [ -f "$home/password" ];then mv "$home/password" "$dir/old-password";fi
trap - ERR
echo 'V3.6 已启动。前台 /planbook/  管理 /planbook/admin/ 。前台免登录，后台使用原密码。'
