const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(__dirname));

const HISTORY_FILE = path.join(__dirname, 'history.json');
const MESSAGE_COOLDOWN_MS = 1000;

let history = {};
if (fs.existsSync(HISTORY_FILE)) {
  try {
    const data = fs.readFileSync(HISTORY_FILE, 'utf-8');
    history = JSON.parse(data);
    console.log('📂 История успешно загружена из history.json');
  } catch (err) {
    console.error('⚠️ Ошибка чтения history.json, создаём новую историю:', err);
    history = {};
  }
}

function saveHistory() {
  try {
    fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2), 'utf-8');
  } catch (err) {
    console.error('⚠️ Ошибка записи в history.json:', err);
  }
}

io.on('connection', (socket) => {
  console.log('Подключился:', socket.id);
  socket.data.lastMsgTime = 0;

  socket.on('join', ({ name, room }) => {
    if (socket.data.room) {
      socket.leave(socket.data.room);
      io.to(socket.data.room).emit('system', {
        text: `${socket.data.name} вышел из чата`,
        time: nowTime()
      });
    }

    socket.data.name = name;
    socket.data.room = room;
    socket.join(room);

    socket.emit('history', history[room] || []);

    io.to(room).emit('system', {
      text: `${name} присоединился к чату`,
      time: nowTime()
    });

    updateOnline(room);
  });

  socket.on('chat message', (text) => {
    const room = socket.data.room;
    if (!room || typeof text !== 'string') return;

    const cleanText = text.trim();
    if (!cleanText) return;

    const now = Date.now();
    if (now - (socket.data.lastMsgTime || 0) < MESSAGE_COOLDOWN_MS) {
      return;
    }
    socket.data.lastMsgTime = now;

    const msg = {
      name: socket.data.name,
      text: cleanText,
      time: nowTime(),
      id: socket.id
    };

    if (!history[room]) history[room] = [];
    history[room].push(msg);

    if (history[room].length > 200) history[room].shift();

    saveHistory();

    io.to(room).emit('chat message', msg);
  });

  socket.on('typing', (isTyping) => {
    const room = socket.data.room;
    if (!room) return;
    socket.to(room).emit('typing', {
      name: socket.data.name,
      isTyping
    });
  });

  socket.on('disconnect', () => {
    const room = socket.data.room;
    if (room) {
      io.to(room).emit('system', {
        text: `${socket.data.name} отключился`,
        time: nowTime()
      });
      updateOnline(room);
    }
    console.log('Отключился:', socket.id);
  });

  function updateOnline(room) {
    const sockets = io.sockets.adapter.rooms.get(room) || new Set();
    const names = [];
    for (const id of sockets) {
      const s = io.sockets.sockets.get(id);
      if (s && s.data.name) names.push(s.data.name);
    }
    io.to(room).emit('online', names);
  }
});

function nowTime() {
  const d = new Date();
  return d.getHours().toString().padStart(2, '0') + ':' +
    d.getMinutes().toString().padStart(2, '0');
}

const PORT = process.env.PORT || 3000;

server.listen(PORT, '0.0.0.0', () => {
  console.log(`✅ Сервер запущен на порту ${PORT}!`);
  console.log(`💾 История сохраняется в history.json`);
  if (PORT === 3000) {
    console.log(`👉 Локально:  http://localhost:${PORT}`);
  }
});
