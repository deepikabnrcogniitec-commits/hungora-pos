# Printer setup

Settings, Printing. Add one printer for bills and, if you like, one for each kitchen station.

| Way to print | Use it when | Prints by itself |
|---|---|---|
| Print window of this device | The printer is plugged into the till by USB, or is an ordinary printer | No, a window opens |
| Network printer | The server runs on the restaurant's network | Yes |
| Print bridge | The server is on the internet | Yes |

Bills and kitchen tickets come in 58 mm and 80 mm. Tested so far with a simulated ESC/POS printer, **not with a real one**, so print test pages with your model first.

## Print window

1. Install the maker's driver and set the paper to 58 or 80 mm.
2. In the print window choose that printer, margins None, and turn headers and footers off. Chrome remembers this.

A browser cannot choose the cutter, open the cash drawer or print without a window. The other two ways do not have the window.

## Network printer

1. Connect the printer with a cable to the same network as the server. Print its self-test page to find its address, and reserve that address in your router.
2. Add a printer: Network printer, the address (such as `192.168.1.50`), port `9100`, paper width, and whether it prints bills or kitchen tickets. For the kitchen, choose stations; leave empty for all.
3. Press Test.

Only local addresses are accepted, for safety.

## Print bridge

A small program on one PC in the restaurant. It needs Node 20 or newer and nothing else.

1. In Settings, Printing choose Create a new key and copy it.
2. Copy `print-bridge/bridge.js` to the PC and run it.

Windows (Command Prompt):

```bat
set SERVER_URL=https://pos.example.com
set BRIDGE_TOKEN=your-key
node bridge.js
```

Linux or Mac:

```bash
SERVER_URL=https://pos.example.com BRIDGE_TOKEN=your-key node bridge.js
```

3. Add printers as "through the print bridge" and press Test. Have the program start with the PC, for example with Task Scheduler.

## Problems

| Message | Try |
|---|---|
| The printer did not respond, or could not be reached | Power, cable, and the address on the self-test page |
| The printer refused the connection | Another port, or raw printing is off in the printer |
| Jobs stay waiting | The bridge is not running. Settings shows when it was last seen |
| Strange characters | The printer is not ESC/POS. Use its driver and the print window |

Recent print jobs in the same page lists failures and prints them again. A failed print never changes the bill.

Not included: opening the cash drawer automatically, label printers and Bluetooth printers.
