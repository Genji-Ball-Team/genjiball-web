// A clock that also runs in a tab nobody looks at: a room's game can't stop because its host is reading something else.
setInterval(() => postMessage(0), 16);
