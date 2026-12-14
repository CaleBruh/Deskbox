#!/bin/zsh
WIDTH=50
source "${0:A:h}/_lib.sh"

CACHE=${TMPDIR:-/tmp}/geeklet-stocks.txt
MAXAGE=600   # quotes are delayed anyway; 10 min keeps the API happy

# US indices plus the Asian markets and the CNY rate. Change the list to
# whatever you follow.
SYMBOLS=(
  "^DJI:DOW" "^GSPC:S&P 500" "^IXIC:NASDAQ"
  "000001.SS:SHANGHAI" "^HSI:HANG SENG" "^N225:NIKKEI"
  "CNY=X:USD/CNY" "GC=F:GOLD"
)

render() {
  local entry sym name json
  for entry in $SYMBOLS; do
    sym=${entry%%:*}; name=${entry#*:}
    # Yahoo rate-limits a burst of back-to-back requests and drops one or two
    # silently, so pace them and retry once before giving up on a symbol.
    local url="https://query1.finance.yahoo.com/v8/finance/chart/${sym//\^/%5E}?interval=1d&range=1mo"
    json=$(curl -sf --max-time 6 -H 'User-Agent: Mozilla/5.0' "$url" 2>/dev/null)
    if [[ -z $json ]]; then
      sleep 1
      json=$(curl -sf --max-time 6 -H 'User-Agent: Mozilla/5.0' "$url" 2>/dev/null)
    fi
    [[ -z $json ]] && continue
    sleep 0.3

    # All parsing and formatting in one pass. The daily change must come from
    # the last two closes: meta.chartPreviousClose is relative to the requested
    # range, so with range=1mo it yields a one-month change, not a daily one.
    print -- "$json" | /usr/bin/python3 -c "
import sys, json
name = sys.argv[1]
try:
    r = json.load(sys.stdin)['chart']['result'][0]
except Exception:
    sys.exit(0)
closes = [c for c in r['indicators']['quote'][0]['close'] if c is not None]
if len(closes) < 2:
    sys.exit(0)
last = r['meta'].get('regularMarketPrice') or closes[-1]
prev = closes[-2]
pct = (last - prev) / prev * 100
arrow = '▼' if pct < 0 else '▲'
w = closes[-14:]
lo, hi = min(w), max(w)
rng = (hi - lo) or 1
bars = '▁▂▃▄▅▆▇█'
spark = ''.join(bars[min(7, int((x - lo) / rng * 7.999))] for x in w)
# FX rates and anything else under 100 need decimals; rounding USD/CNY to an
# integer turns 7.08 into a meaningless '7'.
val = ('%.4f' % last) if last < 10 else ('%.2f' % last) if last < 100 else format(round(last), ',')
print('  %-10s %10s   %s %+6.2f%%  %s' % (name, val, arrow, pct, spark))
" "$name"
  done
}

# Serve cache unless stale; a failed refresh keeps the previous numbers rather
# than blanking the geeklet.
if [[ ! -f $CACHE ]] || (( $(date +%s) - $(stat -f %m "$CACHE") > MAXAGE )); then
  out=$(render)
  [[ -n $out ]] && print -- "$out" > "$CACHE"
fi

label_value 'markets' "$(date -r "$CACHE" '+%H:%M' 2>/dev/null || print '—')"
print -- "$(printf "$FILL%.0s" {1..$WIDTH})"
if [[ -s $CACHE ]]; then
  cat "$CACHE"
else
  row 'quotes' 'unavailable'
fi
