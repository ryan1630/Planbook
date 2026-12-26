#!/bin/bash
set -euo pipefail
umask 077
[[ $EUID != 0 ]] || exit 1
cd "$(dirname "$0")"
base=$PWD
export PB_HOME="$base/.stage/data" GIT_TERMINAL_PROMPT=0
mkdir -p "$PB_HOME"
if [[ ! -s $PB_HOME/password ]]; then
  python3 -c 'import secrets;print(secrets.token_hex(24))' > "$PB_HOME/password"
fi
pid=''
stop_app(){
 if [[ -n $pid ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" || true; pid=''; fi
}
trap stop_app EXIT
trap 'exit 0' TERM INT
start_app(){
 (cd ".stage/$1/pb36" && exec python3 -m uvicorn server:app --host 127.0.0.1 --port 18096) &
 pid=$!
 for i in {1..40}; do
   sleep .25
   kill -0 "$pid" 2>/dev/null || return 1
   if curl -fsS --max-time 2 http://127.0.0.1:18096/planbook/ 2>/dev/null | cmp -s - ".stage/$1/pb36/index.html"; then return 0; fi
 done
 return 1
}
current=''
if [[ -f .stage/current ]]; then current=$(cat .stage/current); start_app "$current"; fi
while true; do
 if timeout 45 git fetch --no-tags origin refs/heads/staging && rev=$(git rev-parse FETCH_HEAD) && [[ $rev != "$current" ]]; then
   tmp=$(mktemp -d .stage/tmp.XXXXXXXX)
   if git archive "$rev" pb36 check.py | tar -x -C "$tmp" && timeout 90 python3 "$tmp/check.py"; then
     if [[ ! -d .stage/$rev ]]; then mv "$tmp" ".stage/$rev"; fi
     stop_app
     if start_app "$rev"; then
       current=$rev
       echo "$rev" > .stage/current
     else
       stop_app
       if [[ -n $current ]]; then start_app "$current"; fi
     fi
   fi
   rm -rf -- "$tmp"
 fi
 if [[ -n $pid ]]; then kill -0 "$pid" || exit 1; fi
 sleep 120
done
