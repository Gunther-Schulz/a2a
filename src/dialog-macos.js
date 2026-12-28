// The dialog on macOS, run by /usr/bin/osascript. The text comes on standard input,
// the recipient and the ID it answers as arguments. Nothing of it becomes code.
// Prints "send" if the owner clicked Send, "cancel" if they did not.
ObjC.import('AppKit');

function build(text, to, answers) {
  const alert = $.NSAlert.alloc.init;
  alert.messageText = 'a2a: send this message?';
  alert.informativeText = `To: ${to}${answers ? `\nAnswers message: ${answers}` : ''}\nNo client data, passwords or private details.`;
  // The first button is the one for the Return key. A key pressed by accident
  // must not send anything.
  alert.addButtonWithTitle('Cancel');
  alert.addButtonWithTitle('Send');
  const box = $.NSScrollView.alloc.initWithFrame($.NSMakeRect(0, 0, 520, 300));
  const view = $.NSTextView.alloc.initWithFrame($.NSMakeRect(0, 0, 505, 300));
  view.string = text;
  view.editable = false;
  view.verticallyResizable = true;
  box.documentView = view;
  box.hasVerticalScroller = true;
  box.borderType = 2;
  alert.accessoryView = box;
  return { alert, view };
}

function run([to, answers]) {
  const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  const text = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding);
  if (text.isNil()) throw new Error('The text is not valid UTF-8');
  const app = $.NSApplication.sharedApplication;
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
  const { alert } = build(text, to, answers);
  app.activateIgnoringOtherApps(true);
  return Number(alert.runModal) === 1001 ? 'send' : 'cancel';
}
