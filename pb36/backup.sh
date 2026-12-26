#!/bin/bash
set -eu
umask 077
mkdir -p /var/backups/planbook3
/usr/bin/python3 - <<'PY'
import sqlite3,datetime
p='/var/backups/planbook3/'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f.sqlite')
with sqlite3.connect('file:/var/lib/planbook3/cloud.sqlite?mode=ro',uri=True) as a, sqlite3.connect(p) as b:
 a.backup(b)
 b.execute('delete from sessions')
 assert b.execute('pragma integrity_check').fetchone()[0]=='ok'
print(p)
PY
