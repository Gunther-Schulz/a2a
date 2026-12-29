// The two windows of a released talk on macOS, run by /usr/bin/osascript. The text
// comes on standard input, the rest as arguments. Nothing of it becomes code.
//   release <to>              prints "allow" or "cancel"
//   countdown <to> <seconds>  prints "send", "stop" or "locked"
ObjC.import('AppKit');
ObjC.import('CoreGraphics');

function buildRelease(text, to) {
  const alert = $.NSAlert.alloc.init;
  alert.messageText = 'a2a: let messages leave without a click?';
  alert.informativeText = `To: ${to}\nNot in a session with client data.`;
  // As in dialog-macos.js: no key can allow it, only a click.
  alert.addButtonWithTitle('Allow');
  alert.addButtonWithTitle('Cancel');
  alert.buttons.objectAtIndex(0).keyEquivalent = '';
  const { box, view } = textBox(text, 520, 300);
  alert.accessoryView = box;
  return { alert, view };
}

function releaseAnswer(code) {
  return Number(code) === 1000 ? 'allow' : 'cancel';
}

function textBox(text, width, height) {
  const box = $.NSScrollView.alloc.initWithFrame($.NSMakeRect(0, 0, width, height));
  const view = $.NSTextView.alloc.initWithFrame($.NSMakeRect(0, 0, width - 15, height));
  view.string = text;
  view.editable = false;
  view.verticallyResizable = true;
  box.documentView = view;
  box.hasVerticalScroller = true;
  box.borderType = 2;
  return { box, view };
}

// A small window in the lower right corner, above the Dock. It never takes the keyboard.
function buildCountdown(text, to, onStop) {
  ObjC.registerSubclass({ name: 'A2aStop', methods: { 'stop:': { types: ['void', ['id']], implementation: onStop } } });
  const target = $.A2aStop.alloc.init;
  const TITLED = 1, NONACTIVATING = 1 << 7, FLOATING = 3, ALL_SPACES = 1, BESIDE_FULL_SCREEN = 1 << 8;
  const panel = $.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, 400, 240), TITLED | NONACTIVATING, 2, false);
  panel.title = `a2a: to ${to}`;
  panel.level = FLOATING;
  panel.hidesOnDeactivate = false;
  panel.collectionBehavior = ALL_SPACES | BESIDE_FULL_SCREEN;
  const { box, view } = textBox(text, 376, 176);
  box.setFrameOrigin($.NSMakePoint(12, 52));
  const label = $.NSTextField.labelWithString('');
  label.setFrame($.NSMakeRect(12, 16, 220, 20));
  const button = $.NSButton.buttonWithTitleTargetAction('Stop', target, 'stop:');
  button.setFrame($.NSMakeRect(288, 10, 100, 32));
  for (const part of [box, label, button]) panel.contentView.addSubview(part);
  const screen = $.NSScreen.mainScreen.visibleFrame;
  panel.setFrameOrigin($.NSMakePoint(screen.origin.x + screen.size.width - panel.frame.size.width - 16, screen.origin.y + 16));
  return { panel, view, label, button, target };
}

// Also true if it cannot be found out, or if another user is at the screen.
function isLocked(state) {
  return !state || state.kCGSSessionOnConsoleKey !== true || Boolean(state.CGSSessionScreenIsLocked);
}

function screenState() {
  ObjC.bindFunction('CGSessionCopyCurrentDictionary', ['id', []]);
  const state = $.CGSessionCopyCurrentDictionary();
  return state.isNil() ? null : ObjC.deepUnwrap(state);
}

function runCountdown(app, text, to, seconds) {
  if (!(seconds > 0)) throw new Error('No time for the countdown');
  if (isLocked(screenState())) return 'locked';
  let stopped = false;
  const { panel, label } = buildCountdown(text, to, () => { stopped = true; });
  panel.orderFrontRegardless;
  for (const end = Date.now() + seconds * 1000; ;) {
    const left = Math.ceil((end - Date.now()) / 1000);
    if (stopped) return 'stop';
    if (isLocked(screenState())) return 'locked';
    if (left <= 0) return 'send';
    label.stringValue = `Leaves by itself in ${left} s`;
    const event = app.nextEventMatchingMaskUntilDateInModeDequeue(0xffffffff, $.NSDate.dateWithTimeIntervalSinceNow(0.2), $.NSDefaultRunLoopMode, true);
    if (!event.isNil()) app.sendEvent(event);
  }
}

function run([mode, to, seconds]) {
  const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  const text = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding);
  if (text.isNil()) throw new Error('The text is not valid UTF-8');
  const app = $.NSApplication.sharedApplication;
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
  if (mode === 'countdown') return runCountdown(app, text, to, Number(seconds));
  if (mode !== 'release') throw new Error('Unknown window');
  const { alert } = buildRelease(text, to);
  app.activateIgnoringOtherApps(true);
  return releaseAnswer(alert.runModal);
}
