# A Linux without a screen, with what src/dialog-linux.js needs and a program that
# moves a simulated mouse and keyboard on a hidden X11 screen.
FROM node:24-trixie-slim
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends gjs gir1.2-gtk-4.0 xvfb xdotool xclip fonts-dejavu-core >/dev/null
