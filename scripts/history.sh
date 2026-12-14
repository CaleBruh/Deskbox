#!/bin/zsh
WIDTH=50
source "${0:A:h}/_lib.sh"

STATE=${TMPDIR:-/tmp}/geeklet-history.tsv
SPAN=7200    # keep 2 hours
SPARK=28     # characters of sparkline, sized to leave room for label + value

# battwatch.sh alerts on thresholds but keeps no series, so there is nothing to
# chart from. This samples on every refresh and keeps its own rolling window.
now=$(date +%s)
pct=$(pmset -g batt | grep -oE '[0-9]+%' | head -1 | tr -d '%')
load=$(sysctl -n vm.loadavg | awk '{print $2}')

# Memory used as a percentage, matching memory.sh (anon + wired + compressed).
pagesize=$(vm_stat | sed -n 's/.*page size of \([0-9]*\).*/\1/p')
eval "$(vm_stat | sed -n \
  -e 's/^Pages wired down: *\([0-9]*\)\./w=\1/p' \
  -e 's/^Anonymous pages: *\([0-9]*\)\./a=\1/p' \
  -e 's/^Pages occupied by compressor: *\([0-9]*\)\./c=\1/p')"
mem=$(( (a + w + c) * pagesize * 100 / $(sysctl -n hw.memsize) ))

# Free space in GiB, so the trend shows whether the disk is still filling.
freeg=$(df -k /System/Volumes/Data | awk 'NR==2 {printf "%.1f", $4/1048576}')

printf '%s\t%s\t%s\t%s\t%s\n' "$now" "${pct:-}" "${load:-}" "${mem:-}" "${freeg:-}" >> "$STATE"

# Prune anything older than the window, in place.
awk -v cutoff=$(( now - SPAN )) -F'\t' '$1 >= cutoff' "$STATE" > "${STATE}.tmp" \
  && mv "${STATE}.tmp" "$STATE"

samples=$(wc -l < "$STATE" | tr -d ' ')
span_min=$(( ( $(tail -1 "$STATE" | cut -f1) - $(head -1 "$STATE" | cut -f1) ) / 60 ))

label_value 'history' "${span_min}m  ·  ${samples} samples"
print -- "$(printf "$FILL%.0s" {1..$WIDTH})"

if (( samples < 2 )); then
  row 'collecting…' 'needs a few refresh cycles'
  exit 0
fi

# column 2 = battery %, fixed 0-100 scale so the line means the same thing
# every time; column 3 = load, auto-scaled to its own window.
render() {
  local col=$1 fixed=$2
  cut -f$col "$STATE" | grep -v '^$' | /usr/bin/python3 -c "
import sys
v=[float(x) for x in sys.stdin.read().split()]
if len(v)<2: sys.exit(0)
b='▁▂▃▄▅▆▇█'
n=$SPARK
# Downsample to the sparkline width by averaging each bucket.
if len(v)>n:
    step=len(v)/n
    v=[sum(v[int(i*step):max(int(i*step)+1,int((i+1)*step))])/
       len(v[int(i*step):max(int(i*step)+1,int((i+1)*step))]) for i in range(n)]
lo,hi=(0.0,100.0) if '$fixed'=='1' else (min(v),max(v))
r=(hi-lo) or 1
print(''.join(b[min(7,max(0,int((x-lo)/r*7.999)))] for x in v) + '\t' + ('%.1f' % v[-1]))
"
}

for spec in "2:battery:1:%" "3:load:0:" "4:memory:1:%" "5:disk free:0:G"; do
  col=${spec%%:*}; rest=${spec#*:}
  label=${rest%%:*}; rest=${rest#*:}
  fixed=${rest%%:*}; unit=${rest#*:}
  out=$(render "$col" "$fixed")
  [[ -z $out ]] && continue
  IFS=$'\t' read -r spark last <<< "$out"
  printf '  %-8s %-*s %7s\n' "$label" $SPARK "$spark" "${last}${unit}"
done
