// The dialog on Linux, run by gjs with GTK 4. The text comes on standard input,
// the recipient and the ID it answers as arguments. Nothing of it becomes code.
// Prints "send" if the owner clicked Send, "cancel" if they did not.
import Gtk from 'gi://Gtk?version=4.0';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GLib from 'gi://GLib';
import System from 'system';

const [to, answers] = ARGV;
const out = Gio.MemoryOutputStream.new_resizable();
out.splice(new GioUnix.InputStream({ fd: 0 }), Gio.OutputStreamSpliceFlags.CLOSE_TARGET, null);
// Stops with an error if the text is not valid UTF-8.
const text = new TextDecoder('utf-8', { fatal: true }).decode(out.steal_as_bytes().toArray());

Gtk.init();
const loop = new GLib.MainLoop(null, false);
let answer = 'cancel';
const window = new Gtk.Window({ title: 'a2a: send this message?', default_width: 560, default_height: 480 });
const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, margin_top: 12, margin_bottom: 12, margin_start: 12, margin_end: 12 });
box.append(new Gtk.Label({ xalign: 0, wrap: true, selectable: false,
  label: `To: ${to}${answers ? `\nAnswers message: ${answers}` : ''}\nNo client data, passwords or private details.` }));
const view = new Gtk.TextView({ editable: false, cursor_visible: false, monospace: true, wrap_mode: Gtk.WrapMode.WORD_CHAR });
view.buffer.set_text(text, -1);
box.append(new Gtk.ScrolledWindow({ child: view, vexpand: true, has_frame: true }));
const buttons = new Gtk.Box({ spacing: 12, halign: Gtk.Align.END });
const cancel = new Gtk.Button({ label: 'Cancel' });
// Send cannot take the keyboard focus and is not the default button, so that no
// key can send: only a click can.
const send = new Gtk.Button({ label: 'Send', focusable: false });
cancel.connect('clicked', () => window.close());
send.connect('clicked', () => { answer = 'send'; window.close(); });
buttons.append(cancel);
buttons.append(send);
box.append(buttons);
const keys = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
keys.connect('key-pressed', (_, key) => { if (key !== Gdk.KEY_Escape) return false; window.close(); return true; });
window.add_controller(keys);
window.connect('close-request', () => { loop.quit(); return false; });
window.child = box;
window.present();
loop.run();
print(answer);
System.exit(0);
