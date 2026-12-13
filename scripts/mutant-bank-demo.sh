#!/usr/bin/env bash
# Shows the mutant bank with a BUG_PROFILE: bash scripts/mutant-bank-demo.sh off | all
# Starts server.js on port 3555, makes four API calls, stops it.
set -u
P=${1:-all}
PORT=3555 BUG_PROFILE=$P DATABASE_URL= node server.js > /tmp/srv.log 2>&1 &
PID=$!; sleep 1.5
echo "== BUG_PROFILE=$P"; grep BUG_PROFILE /tmp/srv.log
C=$(curl -s -i -X POST localhost:3555/bank/api/login -H 'Content-Type: application/json' -d '{"username":"demo_user","password":"demo_pass"}' | grep -i set-cookie | sed 's/.*\(ll_session=[^;]*\).*/\1/')
echo -n "transfer 0.29 -> "; curl -s -X POST localhost:3555/bank/api/transfers -b "$C" -H 'Content-Type: application/json' -d '{"fromAccountId":"acc_1001","toAccountId":"acc_1003","amount":"0.29"}' | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log(j.transfer?j.transfer.amount+' moved':j.error)})"
echo -n "transfer -100 -> HTTP "; curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:3555/bank/api/transfers -b "$C" -H 'Content-Type: application/json' -d '{"fromAccountId":"acc_1001","toAccountId":"acc_1003","amount":"-100"}'
echo -n "jordan's history as demo_user -> HTTP "; curl -s -o /dev/null -w '%{http_code}\n' localhost:3555/bank/api/accounts/acc_1005/transactions -b "$C"
echo -n "GET /bugs/manifest.json -> HTTP "; curl -s -o /dev/null -w '%{http_code}\n' localhost:3555/bugs/manifest.json
kill $PID
