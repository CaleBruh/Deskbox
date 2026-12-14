// Where the GeekTool widgets are on the screen, for the stickman to
// climb on. Made by arrange_desktop.py: do not edit by hand. Run
//   python3 ~/Desktop/Geektool/arrange_desktop.py map
// to make it again after the widgets are moved.
export const DESKTOP_MAP = [
  { id: "g:CPU", x: 24, y: 55, w: 348, h: 120 },
  { id: "g:Memory", x: 24, y: 187, w: 348, h: 120 },
  { id: "g:Disk", x: 24, y: 319, w: 348, h: 50 },
  { id: "g:Battery", x: 24, y: 381, w: 348, h: 92 },
  { id: "g:Status", x: 24, y: 485, w: 348, h: 78 },
  { id: "g:History", x: 24, y: 575, w: 348, h: 88 },
  { id: "g:Network", x: 24, y: 675, w: 348, h: 92 },
  { id: "g:Latency", x: 24, y: 779, w: 348, h: 66 },
  { id: "g:Weather", x: 388, y: 55, w: 348, h: 218 },
  { id: "g:Forecast", x: 388, y: 285, w: 348, h: 114 },
  { id: "g:Clocks", x: 388, y: 411, w: 348, h: 140 },
  { id: "g:Markets", x: 388, y: 563, w: 348, h: 140 },
  { id: "g:Documents", x: 388, y: 715, w: 348, h: 153 },
  { id: "g:System", x: 752, y: 55, w: 348, h: 114 },
  { id: "g:Agents", x: 752, y: 181, w: 348, h: 140 },
  { id: "g:Storage", x: 752, y: 333, w: 348, h: 296 },
  { id: "g:Big Files", x: 752, y: 641, w: 348, h: 322 },
  { id: "g:Sessions", x: 24, y: 991, w: 1076, h: 24 },
];

// The lowest he can stand: the bottom of the space the widgets use.
export const DESKTOP_FLOOR = 1015;
