#!/bin/zsh
source "${0:A:h}/_lib.sh"

ncpu=$(sysctl -n hw.ncpu)

# Load averages. ps %cpu is a decaying average, so summing it is cheap and
# close enough for a meter — far cheaper than a two-sample `top`.
read l1 l5 l15 <<<"$(sysctl -n vm.loadavg | tr -d '{}')"

total=$(ps -A -o %cpu= | awk '{s+=$1} END {printf "%.0f", s}')
pct=$(( total / ncpu ))
(( pct > 100 )) && pct=100

label_value 'cpu' "${pct}%"
bar $pct
label_value 'load' "$l1  $l5  $l15"
print -- ''

ps -Aco %cpu=,comm= | sort -rn | head -4 | while read c name; do
  row "${name:t}" "$(printf '%.1f' $c)"
done
