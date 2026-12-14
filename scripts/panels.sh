#!/bin/zsh
# Text for the five info panels in the fourth desktop column (drawn by
# web/column.js). Each panel starts with a marker line "@@ name", then a
# title line written as LABEL<tab>VALUE, then the body lines.
#
# The body uses the same helpers as the panel scripts, so it lines up with
# them character for character.

WIDTH=50
source "${0:A:h}/_lib.sh"

# The title is printed in two parts; the widget joins them and adds its button.
title() { print -- "@@ $1"; print -- "${2:u}\t$3"; }

# ---------------------------------------------------------------- TODAY ----
# How far through the day, the week (Monday first) and the year we are.
read -r dow hh mm doy year <<< "$(date '+%u %H %M %j %Y')"
mins=$(( 10#$hh * 60 + 10#$mm ))
days_in_year=365
(( (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 )) && days_in_year=366
day_pct=$((  mins * 100 / 1440 ))
week_pct=$(( ((dow - 1) * 1440 + mins) * 100 / 10080 ))
year_pct=$(( ((10#$doy - 1) * 1440 + mins) * 100 / (days_in_year * 1440) ))

title today 'today' "$(date '+%a %d %b' | tr '[:lower:]' '[:upper:]')"
label_value 'day'  "${day_pct}%";  bar $day_pct
label_value 'week' "${week_pct}%"; bar $week_pct
label_value 'year' "${year_pct}%"; bar $year_pct

# ------------------------------------------------------------ DOWNLOADS ----
# The five newest things in the Downloads folder. (Nom) = newest first, and
# no error if the folder is empty or cannot be read.
items=(~/Downloads/*(Nom))
title downloads 'downloads' "${#items} items"
if (( ${#items} == 0 )); then
  print -- '  nothing here, or no permission to look'
else
  for f in ${items[1,5]}; do
    if [[ -d $f ]]; then size='folder'
    else size=$(human $(stat -f %z "$f" 2>/dev/null || echo 0))
    fi
    row "${f:t}" "$size"
  done
fi

# ------------------------------------------------------------ PROCESSES ----
total=$(ps -ax -o pid= | wc -l | tr -d ' ')
threads=$(ps -axM -o pid= | wc -l | tr -d ' ')
mine=$(ps -ax -o user= | grep -c "^$USER")
apps=("${(@f)$(lsappinfo visibleProcessList 2>/dev/null | grep -oE '"[^"]+"' | tr -d '"' | tr '_' ' ')}")
[[ -z ${apps[1]} ]] && apps=()

title processes 'processes' "$total running"
label_value 'threads' "$threads"
label_value 'mine / system' "$mine / $(( total - mine ))"
label_value 'apps open' "${#apps}"
# Fit the app names on two lines.
line='' ; printed=0
for a in $apps; do
  if (( ${#line} + ${#a} + 2 > WIDTH - 2 )); then
    (( printed < 2 )) && print -- "  $line"
    (( printed++ ))
    line=$a
  else
    line=${line:+$line, }$a
  fi
done
(( printed < 2 )) && [[ -n $line ]] && print -- "  $line"

# ------------------------------------------------------------- CALENDAR ----
# The month as a grid across the full width, today in square brackets.
today=$(date '+%-d')
title calendar 'calendar' "$(date '+%b %Y' | tr '[:lower:]' '[:upper:]')"
out=''
for d in Su Mo Tu We Th Fr Sa; do out+=$(printf '%6s ' $d); done
print -- "$out"
cal | tail -n +3 | while IFS= read -r week; do
  [[ -z ${week// /} ]] && continue
  week=${(r:20:)week}
  out=''
  for i in {0..6}; do
    d=${week[i*3+1,i*3+2]// /}
    if [[ $d == $today ]]; then out+=$(printf '%6s]' "[$d")
    else out+=$(printf '%6s ' "$d")
    fi
  done
  print -- "$out"
done

# ------------------------------------------------------------- SWITCHES ----
# Things on this Mac that are either on or off.
on=0
state() { if [[ $1 == 1 ]]; then (( on++ )); print on; else print off; fi }

wifi_dev=$(networksetup -listallhardwareports 2>/dev/null | awk '/Wi-Fi/{getline; print $2}')
[[ $(networksetup -getairportpower ${wifi_dev:-en0} 2>/dev/null) == *On ]] && w=1 || w=0
[[ $(system_profiler SPBluetoothDataType 2>/dev/null | grep -m1 'State:') == *On ]] && b=1 || b=0
[[ $(defaults read -g AppleInterfaceStyle 2>/dev/null) == Dark ]] && k=1 || k=0
[[ $(pmset -g 2>/dev/null | awk '/lowpowermode/{print $2}') == 1 ]] && l=1 || l=0
[[ $(pmset -g batt 2>/dev/null | head -1) == *'AC Power'* ]] && c=1 || c=0

rows=$(
  label_value 'wi-fi'     $(state $w)
  label_value 'bluetooth' $(state $b)
  label_value 'dark mode' $(state $k)
  label_value 'low power' $(state $l)
  label_value 'charger'   $(state $c)
)
title switches 'switches' "$(( w + b + k + l + c )) of 5 on"
print -- "$rows"

# ----------------------------------------------------------------- DATA ----
# Facts about this Mac for the games. This part is not shown on the desktop.
# Everything here is read from files the panel scripts have already
# saved, so it costs almost nothing. A fact that cannot be read is left out.
print -- '@@ data'

# Weather right now: rain, sun or other (from the weather panel's file).
wttr=${TMPDIR:-/tmp}/geeklet-wttr.json
if [[ -s $wttr ]]; then
  desc=$(/usr/bin/jq -r '.current_condition[0].weatherDesc[0].value // empty' "$wttr" 2>/dev/null)
  case ${desc:l} in
    '')                                   ;;
    *rain*|*drizzle*|*shower*|*thunder*)  print -- 'weather=rain' ;;
    *sunny*|*clear*)                      print -- 'weather=sun' ;;
    *)                                    print -- 'weather=other' ;;
  esac
fi

# Charger: already worked out for the SWITCHES panel above.
(( c )) && print -- 'charger=on' || print -- 'charger=off'

# How busy the Mac is: 1-minute load divided by the number of cores.
# About 0 is idle, 1 or more is very busy.
load=$(sysctl -n vm.loadavg 2>/dev/null | awk '{print $2}')
cores=$(sysctl -n hw.ncpu 2>/dev/null)
[[ -n $load && -n $cores ]] && printf 'busy=%.2f\n' $(( load / cores ))

# The ten largest files (from the Big Files panel's file): size, then name.
big=${TMPDIR:-/tmp}/geeklet-bigfiles.txt
if [[ -s $big ]]; then
  head -10 "$big" | while IFS=$'\t' read -r bytes file_path; do
    [[ $bytes == <-> ]] && print -- "file=$bytes\t${file_path:t}"
  done
fi

# The eight busiest programs right now: share of one core, then the name.
# Only the short name is kept (no folders, no arguments).
ps -Aceo pcpu=,comm= -r 2>/dev/null | head -8 | while read -r cpu name; do
  [[ -n $name && $cpu == <->.<-> ]] && print -- "proc=$cpu\t$name"
done
