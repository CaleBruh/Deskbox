#!/bin/zsh
source "${0:A:h}/_lib.sh"

STATE=${TMPDIR:-/tmp}/geeklet-net.state
IPCACHE=${TMPDIR:-/tmp}/geeklet-wanip.cache
IPMAXAGE=900   # re-check the public IP at most every 15 min

iface=$(route -n get default 2>/dev/null | sed -n 's/.*interface: *\(.*\)/\1/p')
if [[ -z $iface ]]; then
  label_value 'network' 'offline'
  exit 0
fi

lan=$(ipconfig getifaddr "$iface" 2>/dev/null)

# Recent macOS only reveals the SSID to apps holding Location Services
# permission, so this is usually empty. Fall back to the hardware port
# name ("Wi-Fi") rather than showing a bare BSD device name.
ssid=$(networksetup -getairportnetwork "$iface" 2>/dev/null | sed -n 's/^Current Wi-Fi Network: *\(.*\)/\1/p')
if [[ -z $ssid ]]; then
  ssid=$(networksetup -listallhardwareports 2>/dev/null \
    | awk -v d="$iface" '/^Hardware Port:/ {p=substr($0,16)} /^Device:/ && $2==d {print p; exit}')
fi

label_value 'network' "${ssid:-$iface}"
print -- "$(printf "$FILL%.0s" {1..$WIDTH})"
[[ -n $lan ]] && row 'lan' "$lan"

# Public IP, cached — never block the refresh on a network round-trip.
if [[ -f $IPCACHE ]] && (( $(date +%s) - $(stat -f %m "$IPCACHE") < IPMAXAGE )); then
  wan=$(<"$IPCACHE")
else
  wan=$(curl -s --max-time 2 https://api.ipify.org 2>/dev/null)
  [[ -n $wan ]] && print -n -- "$wan" > "$IPCACHE"
fi
[[ -n $wan ]] && row 'wan' "$wan"

# Throughput: delta against the previous sample.
now=$(date +%s)
read rx tx <<<"$(netstat -ibn | awk -v i="$iface" '$1==i && $3 ~ /^<Link/ {print $7, $10; exit}')"

if [[ -f $STATE ]]; then
  read p_now p_rx p_tx <<<"$(<"$STATE")"
  dt=$(( now - p_now ))
  if (( dt > 0 && rx >= p_rx && tx >= p_tx )); then
    row 'down' "$(human $(( (rx - p_rx) / dt )))/s"
    row 'up'   "$(human $(( (tx - p_tx) / dt )))/s"
  fi
fi
print -- "$now $rx $tx" > "$STATE"
