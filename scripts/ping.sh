#!/bin/zsh
WIDTH=50
source "${0:A:h}/_lib.sh"

STATE=${TMPDIR:-/tmp}/geeklet-ping.tsv
SPAN=3600
SPARK=22

# One probe per refresh against the default gateway (pure LAN/Wi-Fi health) and
# one off-network. Kept to a single packet with a short deadline so a dead link
# costs a second, not a stalled geeklet.
gw=$(route -n get default 2>/dev/null | sed -n 's/.*gateway: *//p' | head -1)

probe() {  # probe <host> -> rtt ms, or empty
  ping -c1 -W 1200 "$1" 2>/dev/null \
    | sed -n 's/.*time=\([0-9.]*\).*/\1/p' | head -1
}

lan=$(probe "${gw:-127.0.0.1}")
wan=$(probe 223.5.5.5)   # AliDNS: reachable from inside CN, unlike 8.8.8.8

now=$(date +%s)
printf '%s\t%s\t%s\n' "$now" "${lan:-}" "${wan:-}" >> "$STATE"
awk -v cutoff=$(( now - SPAN )) -F'\t' '$1 >= cutoff' "$STATE" > "${STATE}.tmp" \
  && mv "${STATE}.tmp" "$STATE"

label_value 'latency' "${gw:-no gateway}"
print -- "$(printf "$FILL%.0s" {1..$WIDTH})"

spark_for() {
  cut -f$1 "$STATE" | grep -v '^$' | /usr/bin/python3 -c "
import sys
v=[float(x) for x in sys.stdin.read().split()]
if not v: sys.exit(0)
b='▁▂▃▄▅▆▇█'
n=$SPARK
if len(v)>n:
    s=len(v)/n
    v=[max(v[int(i*s):max(int(i*s)+1,int((i+1)*s))]) for i in range(n)]
lo,hi=min(v),max(v); r=(hi-lo) or 1
print(''.join(b[min(7,int((x-lo)/r*7.999))] for x in v)+'\t'+('%.0f'%v[-1]))
"
}

for spec in "2:gateway:$lan" "3:internet:$wan"; do
  col=${spec%%:*}; rest=${spec#*:}; label=${rest%%:*}; cur=${rest#*:}
  if [[ -z $cur ]]; then
    printf '  %-9s %-*s %7s\n' "$label" $SPARK '' 'timeout'
    continue
  fi
  out=$(spark_for "$col")
  IFS=$'\t' read -r spark last <<< "$out"
  printf '  %-9s %-*s %6sms\n' "$label" $SPARK "$spark" "${last:-$cur}"
done
