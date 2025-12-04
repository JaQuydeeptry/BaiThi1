const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const http = require('http');
const dotenv = require('dotenv'); // Thêm cái này để đọc file .env
const { Server } = require("socket.io");

// Cấu hình đọc biến môi trường
dotenv.config();

const app = express();
const server = http.createServer(app);

// --- 1. CẤU HÌNH CORS & SOCKET.IO ---
// Mở kết nối "*" để Netlify (Frontend) giao tiếp thoải mái với Render (Backend)
const io = new Server(server, {
  cors: {
    origin: "*", 
    methods: ["GET", "POST"]
  }
});

app.use(cors({ origin: "*" })); 
app.use(express.json());

// --- 2. KẾT NỐI MONGODB (DÙNG BIẾN MÔI TRƯỜNG BẢO MẬT) ---
// Server sẽ tự lấy link từ file .env (máy local) hoặc Environment Variables (trên Render)
const MONGO_URI = process.env.MONGO_URI;

mongoose.connect(MONGO_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true
})
.then(() => console.log("✅ KẾT NỐI MONGODB THÀNH CÔNG!"))
.catch(err => console.log("❌ Lỗi kết nối MongoDB:", err));

// --- 3. ĐỊNH NGHĨA DATABASE SCHEMA (Tích hợp luôn tại đây) ---
// Tạo bảng dữ liệu trực tiếp để tránh lỗi "thiếu file models"
const OptionSchema = new mongoose.Schema({
    text: String,
    votes: { type: Number, default: 0 }
});

const PollSchema = new mongoose.Schema({
    question: { type: String, required: true },
    options: [OptionSchema], // Mảng các lựa chọn
    votedBy: [{ type: String }], // Lưu ID/IP người đã vote để chống spam
    likedBy: [{ type: String }], // Lưu người đã like
    likes: { type: Number, default: 0 },
    totalVotes: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now }
});

const Poll = mongoose.model('Poll', PollSchema);

// --- 4. API ROUTES (LOGIC XỬ LÝ) ---

// API: Lấy tất cả Polls
app.get('/api/polls', async (req, res) => {
  try {
    const polls = await Poll.find().sort({ createdAt: -1 });
    res.json(polls);
  } catch (err) { res.status(500).json(err); }
});

// API: Tạo Poll mới
app.post('/api/polls', async (req, res) => {
  try {
    // Logic: Nếu frontend gửi options dạng chuỗi ["A", "B"], ta cần chuyển thành object
    const { question, options, userId } = req.body;
    
    // Đảm bảo options có đúng cấu trúc
    const formattedOptions = options.map(opt => {
        return typeof opt === 'string' ? { text: opt, votes: 0 } : opt;
    });

    const newPoll = new Poll({
        question,
        options: formattedOptions,
        votedBy: [],
        likedBy: []
    });

    const savedPoll = await newPoll.save();
    io.emit('poll_created', savedPoll); // Báo cho mọi người biết có Poll mới
    res.status(200).json(savedPoll);
  } catch (err) { 
      console.log(err);
      res.status(500).json(err); 
  }
});

// API: Vote (Bỏ phiếu)
app.post('/api/polls/:id/vote', async (req, res) => {
  const { userId, optionId } = req.body; // userId có thể là IP hoặc ID ngẫu nhiên từ client
  try {
    const poll = await Poll.findById(req.params.id);
    if (!poll) return res.status(404).json("Poll not found");

    // Kiểm tra xem người này vote chưa (nếu có userId)
    if (userId && poll.votedBy.includes(userId)) {
        return res.status(403).json("Bạn đã bỏ phiếu rồi!");
    }

    // Tìm lựa chọn để cộng điểm
    const option = poll.options.id(optionId); // Tìm sub-document theo ID
    if (option) {
      option.votes++;
      if (userId) poll.votedBy.push(userId);
      poll.totalVotes++;
      
      await poll.save();
      io.emit('poll_updated', poll); // Real-time cập nhật ngay lập tức
      res.status(200).json(poll);
    } else {
      res.status(404).json("Option not found");
    }
  } catch (err) { res.status(500).json(err); }
});

// API: Like (Thả tim)
app.post('/api/polls/:id/like', async (req, res) => {
  const { userId } = req.body;
  try {
    const poll = await Poll.findById(req.params.id);
    if (!poll) return res.status(404).json("Poll not found");

    if (poll.likedBy.includes(userId)) {
      poll.likes = Math.max(0, poll.likes - 1); // Tránh âm
      poll.likedBy.pull(userId);
    } else {
      poll.likes++;
      poll.likedBy.push(userId);
    }
    await poll.save();
    io.emit('poll_updated', poll); // Real-time
    res.status(200).json(poll);
  } catch (err) { res.status(500).json(err); }
});

// Route test server
app.get('/', (req, res) => {
    res.send('Server VinaPoll đang chạy ngon lành!');
});

// --- 5. KHỞI CHẠY SERVER ---
const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`🚀 Server đang chạy trên cổng ${PORT}`);
});