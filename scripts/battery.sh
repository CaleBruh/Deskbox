#!/bin/zsh
source "${0:A:h}/_lib.sh"

raw=$(pmset -g batt | grep -i InternalBattery)
pct=$(print -- "$raw" | grep -oE '[0-9]+%' | head -1 | tr -d '%')
state=$(print -- "$raw" | grep -oE 'discharging|charging|charged' | head -1)
osest=$(print -- "$raw" | grep -oE '[0-9]+:[0-9]+ remaining' | cut -d' ' -f1)

[[ -z $pct ]] && { label_value 'power' 'ac'; exit 0 }

# Derive runtime from the actual
# instantaneous current draw instead of pmset's smoothed estimate, which lags
# badly after a load change. InstantAmperage is an unsigned 64-bit field that
# wraps for negative (discharging) values, hence the 2**64 correction.
#
# Uses /usr/bin/python3 explicitly: GeekTool runs commands with a minimal PATH
# that does not include /usr/local/bin, and the arithmetic needs big ints that
# awk's doubles cannot represent precisely.
calc=$(/usr/bin/python3 -c "
import subprocess, re
d = subprocess.run(['ioreg','-rn','AppleSmartBattery'],
                   capture_output=True, text=True).stdout
def g(k):
    m = re.search(r'\"%s\" = (-?\d+)' % k, d)
    return int(m.group(1)) if m else 0
cap, amp, volt = g('AppleRawCurrentCapacity'), g('InstantAmperage'), g('Voltage')
mx, design = g('AppleRawMaxCapacity'), g('DesignCapacity')
if amp > 2**63: amp -= 2**64
draw = abs(amp)
mins = 'NA' if draw < 5 or cap < 1 else '%.0f' % (cap / draw * 60)
watts = '0' if draw < 5 else '%.1f' % (draw * volt / 1e6)
health = '%.0f' % (mx / design * 100) if design else 'NA'
print('%s|%s|%s' % (mins, watts, health))
" 2>/dev/null)

mins=${calc%%|*}; rest=${calc#*|}
watts=${rest%%|*}; health=${rest#*|}

label_value 'battery' "${pct}%"
bar $pct

if [[ $state == discharging && $mins != NA && -n $mins ]]; then
  label_value 'drain' "$(printf '%dh%02dm' $((mins/60)) $((mins%60)))  ${watts}W"
  label_value 'dies at' "$(date -v+${mins}M '+%-I:%M %p')"
elif [[ $state == charging ]]; then
  if [[ -n $osest ]]; then
    tfm=$(( ${osest%%:*} * 60 + ${osest##*:} ))
    label_value 'charging' "full $(date -v+${tfm}M '+%-I:%M %p')"
  else
    label_value 'charging' '—'
  fi
else
  label_value "${state:-on power}" '—'
fi

cycles=$(ioreg -rn AppleSmartBattery | sed -n 's/.*"CycleCount" = \([0-9]*\).*/\1/p' | head -1)
label_value 'health' "${health}%  ${cycles} cyc"

[[ $(pmset -g | grep -i lowpowermode | awk '{print $2}') == 1 ]] && \
  label_value 'low power' 'on'
