require('dotenv').config();
const express = require('express')
const fs = require('fs')
const bodyParser = require('body-parser');
const cors = require('cors');
const app = express();
const cloudinary = require('cloudinary').v2;
const http = require('http');
const { Server } = require('socket.io');
const helmet = require('helmet')
const bycrypt = require('bcryptjs')
const { initializeApp, cert } = require('firebase-admin/app');
const { getMessaging } = require('firebase-admin/messaging');

const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT
    ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)
    : require('./firebase-service-account.json');

//middlewares
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static('./uploads'));
app.use(helmet())

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});


//multer configuration
const multer = require('multer');
const storage = multer.memoryStorage();
const uploads = multer({ storage });

//cloudinary 
cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
});
const uploadImages = async (files) => {
    const urls = [];
    for (const file of files) {
        const result = await cloudinary.uploader.upload(
            `data:${file.mimetype};base64,${file.buffer.toString('base64')}`,
            {
            quality: 'auto:best',
            }
            );
        urls.push(result.secure_url);
    }
    return urls;
};
const uploadImage = async (file) => {
    const result = await cloudinary.uploader.upload(
        `data:${file.mimetype};base64,${file.buffer.toString('base64')}`,
        {
            quality: 'auto:best',
        }
    );
    return result.secure_url;
};

const firebaseApp = initializeApp({
    credential: cert(serviceAccount),
});

const messaging = getMessaging(firebaseApp);

console.log('Firebase Admin initialized successfully');


//mongodb connection
const mongoose = require('mongoose');
mongoose.connect(process.env.MONGODB_URI)
    .then(() => console.log('mongoDb is connected'))
   

    //schemas
const userSchema = new mongoose.Schema({
    username: String,
    name: String,
    email: {
        type: String,
        unique: true
    },
    password: String,
    bio: String,
    profileImage: String,
    // Firebase Push Notification Tokens
    fcmTokens: {
        type: [String],
        default: []
    }
}, {
    versionKey: false
});

const bookSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },

  images: {
    type: [String],
    required: true,
    validate: {
      validator: function (value) {
        return value.length >= 1 && value.length <= 4;
      },
      message: 'Book must have 1 or 2 images',
    },
  },

  title: {
    type: String,
    required: true,
    trim: true,
  },

  condition: {
    type: String,
    required: true,
    enum: ['Like New', 'Good', 'Fair', 'Poor'],
  },

  description: {
    type: String,
    required: true,
    trim: true,
  },
  location: {
  name: String,
  latitude: Number,
  longitude: Number
},

  price: {
    type: Number,
    required: true,
    min: 1,
  },

}, { timestamps: true });

const cartSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },

  books: [
    {
      bookId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Book'
      },
      addedAt: {
        type: Date,
        default: Date.now
      }
    }
  ]
});

const followSchema = new mongoose.Schema({
  followerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  followingId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }
}, { timestamps: true });
// Same user duplicate follow nahi kar sakta
followSchema.index(
  { followerId: 1, followingId: 1 },
  { unique: true }
);

// CONVERSATION SCHEMA

const conversationSchema = new mongoose.Schema({
  buyerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  sellerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  bookId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Book',
    required: true
  },
  lastMessage: {
    type: String,
    default: ''
  },
  lastMessageAt: {
    type: Date,
    default: Date.now
  },
  buyerUnreadCount: {
  type: Number,
  default: 0
},

sellerUnreadCount: {
  type: Number,
  default: 0
},
  deletedBy: [
  {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
],
}, { timestamps: true });

const messageSchema = new mongoose.Schema({
  chatId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Conversation',
    required: true
  },
  senderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  text: {
    type: String,
    required: true,
    trim: true
  }
}, { timestamps: true });

    //collections
const User = mongoose.model('User', userSchema)
const Book = mongoose.model('Book', bookSchema);
const Cart = mongoose.model('Cart',cartSchema)
const Follow = mongoose.model('Follow',followSchema)
const Conversation = mongoose.model('Conversation',conversationSchema);
const Message = mongoose.model('Message',messageSchema);


    //REST APIs
app.post('/add-user', async (req, res) => {
    let { username, email, password, name } = req.body;
    if (!username || !email || !password || !name) {
        return res.status(404).json({ message: 'Required All Fields..' })
    }
    if (!/^\S+$/.test(username)) {
        return res.status(404).json({
            message: "Username must not contain spaces",
        });
    }
    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.(com|org|net|in|edu)$/;
    if (!emailRegex.test(email)) {
        return res.status(404).json({ message: "Invalid email format" });
    }
    if (password.length <= 8) {
        return res.status(404).json({ message: "Password must be greater than 8 characters" });
    }
    username = username.toLowerCase();
    const hashPass = await bycrypt.hash(password,12)
    const newUser = new User({ username, email, password: hashPass, name });
    await newUser.save()
    res.status(201).json({
        message: "User added successfully",
        data: newUser
    });
})

app.post('/login', async (req, res) => {
    let { username, pass } = req.body;
    if (!username || !pass) {
        return res.status(404).json({ message: 'Required All Fields..' })
    }
    username = username.toLowerCase();
    const newUser = await User.findOne({ username });
    if (!newUser) {
        return res.status(404).json({ message: 'Username not Found..!!' })
    }
    const isMatch = await bycrypt.compare(pass, newUser.password);

if (isMatch) {
  return res.status(200).json({
    message: 'User Login Successful',
    userId: newUser._id
  });
}

return res.status(401).json({
  message: 'Password is incorrect'
});
})

// Save Firebase FCM Token
app.post('/save-fcm-token', async (req, res) => {
    try {
        const { userId, token } = req.body;

        if (!userId || !token) {
            return res.status(400).json({
                success: false,
                message: 'userId and token are required'
            });
        }

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid userId'
            });
        }

        const user = await User.findByIdAndUpdate(
            userId,
            {
                $addToSet: {
                    fcmTokens: token
                }
            },
            { new: true }
        );

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        return res.status(200).json({
            success: true,
            message: 'FCM Token saved successfully'
        });

    } catch (error) {
        console.log('Save FCM Token Error:', error);

        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

app.get('/users/:Id', async (req, res) => {
    const Id = req.params.Id;
    const newUser = await User.findById(Id)
    res.json(newUser);
})


app.post('/update-profile', uploads.single('Image'), async (req, res) => {
  try {
    let { Id, name, username, email, bio } = req.body;

    if (!mongoose.isValidObjectId(Id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or missing userId'
      });
    }

    const existingUser = await User.findById(Id);

    if (!existingUser) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    let updateData = {};

    if (name) updateData.name = name;

    if (username) {
      if (username !== username.toLowerCase()) {
        return res.status(400).json({
          success: false,
          message: 'Username must be lowercase'
        });
      }
      updateData.username = username;
    }

    if (email) updateData.email = email;

    if (bio !== undefined) updateData.bio = bio;

    let oldProfileImage = existingUser.profileImage;

    // Upload new image
    if (req.file) {
      const newImageUrl = await uploadImage(req.file);
      updateData.profileImage = newImageUrl;
    }

    // Save updated data in MongoDB
    const updatedUser = await User.findByIdAndUpdate(
      Id,
      updateData,
      { new: true }
    );

    // Delete old image only after new image is saved
    if (req.file && oldProfileImage) {
      try {
        if (oldProfileImage.includes('res.cloudinary.com')) {

          let publicId = new URL(oldProfileImage)
            .pathname.split('/upload/')[1];

          publicId = publicId.replace(/^v\d+\//, '');
          publicId = publicId.replace(/\.[^/.]+$/, '');

          const result = await cloudinary.uploader.destroy(publicId);

          console.log('Old Profile Image Deleted:', result.result);
        }
      } catch (deleteError) {
        console.log('Old Image Delete Error:', deleteError);
      }
    }

    return res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      data: updatedUser
    });

  } catch (error) {
    console.log('Update Profile Error:', error);

    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

app.post('/change-password', async (req, res) => {
  try {

    const { userId, oldPassword, newPassword } = req.body;

    if (!userId || !oldPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'All fields are required'
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters'
      });
    }

    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Check old password
    let isMatch = false;

    try {
      isMatch = await bycrypt.compare(oldPassword, user.password);
    } catch (error) {
      isMatch = false;
    }

    // Legacy plaintext password support
    if (!isMatch && user.password === oldPassword) {
      isMatch = true;
    }

    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Old password is incorrect'
      });
    }

    // Hash new password
    const hashedPassword = await bycrypt.hash(newPassword, 12);

    user.password = hashedPassword;
    await user.save();

    res.status(200).json({
      success: true,
      message: 'Password changed successfully'
    });

  } catch (error) {
    console.log('Change password error:', error);

    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
});

app.post('/add-book', uploads.array('images', 4), async (req, res) => {
    try {
        const { userId, title, condition, description, price,locationName,latitude,longitude } = req.body;
        // Validation
        if (!userId || !title || !condition || !description || !price) {
            return res.status(400).json({
                message: 'All fields are required'
            });
        }
        if (!req.files || req.files.length < 1 || req.files.length > 4) {
            return res.status(400).json({
                message: 'Please upload 1 or 2 images'
            });
        }
        // Cloudinary upload
        const imageUrls = await uploadImages(req.files);
        // MongoDB save
        const newBook = new Book({
            userId,
            images: imageUrls,
            title,
            condition,
            description,
            location: {
                        name: locationName,
                        latitude: Number(latitude),
                        longitude: Number(longitude)
                      },
            price: Number(price)
        });
        const savedBook = await newBook.save();
        res.status(201).json({
            success: true,
            message: 'Book added successfully',
            data: savedBook
        });
    } catch (error) {
        console.log('Add Book Error:', error);
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});


app.delete('/delete-book/:bookId', async (req, res) => {
  try {
    const { bookId } = req.params;
    const { userId } = req.body;

    // Validate IDs
    if (
      !mongoose.isValidObjectId(bookId) ||
      !mongoose.isValidObjectId(userId)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Invalid userId or bookId'
      });
    }

    // Check book belongs to this user
    const book = await Book.findOne({
      _id: bookId,
      userId: userId
    });

    if (!book) {
      return res.status(404).json({
        success: false,
        message: 'Book not found or unauthorized'
      });
    }

    // Delete images from Cloudinary
    for (const imageUrl of book.images) {

      const url = new URL(imageUrl);

      let publicId = url.pathname.split('/upload/')[1];

      // Remove version (v123456789/)
      publicId = publicId.replace(/^v\d+\//, '');

      // Remove file extension
      publicId = publicId.replace(/\.[^/.]+$/, '');

      const result = await cloudinary.uploader.destroy(publicId);
    }

    // Delete book from MongoDB
    await Book.findByIdAndDelete(bookId);

    res.status(200).json({
      success: true,
      message: 'Book and images deleted successfully'
    });

  } catch (error) {
    console.log('Delete Book Error:', error);

    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});




app.get('/user-books', async (req, res) => {
    try {

        const { userId } = req.query;

        let books;

        if (userId) {

            books = await Book.find({ userId: userId })
                .sort({ createdAt: -1 });

        } else {

            books = await Book.aggregate([
                {
                    $sample: {
                        size: await Book.countDocuments()
                    }
                }
            ]);

            await Book.populate(books, {
                path: 'userId',
                select: 'name username profileImage'
            });
        }

        if (userId) {
            await Book.populate(books, {
                path: 'userId',
                select: 'name username profileImage'
            });
        }

        res.status(200).json({
            success: true,
            data: books
        });

    } catch (error) {

        res.status(500).json({
            success: false,
            message: error.message
        });

    }
});

app.post('/add-to-cart', async (req, res) => {
  try {
    const { userId, bookId } = req.body;

    if (!userId || !bookId) {
      return res.status(400).json({
        success: false,
        message: 'userId and bookId required'
      });
    }

    let cart = await Cart.findOne({ userId });

    if (!cart) {
      cart = new Cart({
        userId,
        books: [{ bookId }]
      });

      await cart.save();
    } else {
      const alreadyAdded = cart.books.some(
        item => item.bookId.toString() === bookId
      );

      if (alreadyAdded) {
        return res.status(200).json({
          success: true,
          message: 'Book already in cart'
        });
      }

      cart.books.push({ bookId });
      await cart.save();
    }

    res.status(200).json({
      success: true,
      message: 'Book added to cart'
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});
app.get('/cart/:userId', async (req, res) => {
  try {
    const cart = await Cart.findOne({
      userId: req.params.userId
    }).populate({
      path: 'books.bookId',
      populate: {
        path: 'userId',
        select: 'name username profileImage'
      }
    });

    res.status(200).json({
      success: true,
      data: cart ? cart.books : []
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});
app.delete('/remove-cart/:userId/:bookId', async (req, res) => {
  try {
    const { userId, bookId } = req.params;

    await Cart.findOneAndUpdate(
      { userId },
      {
        $pull: {
          books: { bookId: bookId }
        }
      }
    );

    res.status(200).json({
      success: true,
      message: 'Book removed from cart'
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

app.post('/follow', async (req, res) => {
  try {
    const { followerId, followingId } = req.body;

    if (!followerId || !followingId) {
      return res.status(400).json({
        success: false,
        message: 'Both user IDs are required'
      });
    }

    // Apne aap ko follow nahi kar sakta
    if (followerId === followingId) {
      return res.status(400).json({
        success: false,
        message: 'You cannot follow yourself'
      });
    }

    // Already follow check
    const alreadyFollow = await Follow.findOne({
      followerId,
      followingId
    });

    if (alreadyFollow) {
      return res.status(200).json({
        success: false,
        message: 'Already following this user'
      });
    }

    // Save follow
    const newFollow = new Follow({
      followerId,
      followingId
    });

    await newFollow.save();

    res.status(200).json({
      success: true,
      message: 'User followed successfully'
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

app.delete('/unfollow', async (req, res) => {
  try {
    const { followerId, followingId } = req.body;

    if (!followerId || !followingId) {
      return res.status(400).json({
        success: false,
        message: 'Both user IDs are required'
      });
    }

    const result = await Follow.findOneAndDelete({
      followerId,
      followingId
    });

    if (!result) {
      return res.status(404).json({
        success: false,
        message: 'Follow record not found'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Unfollowed successfully'
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

app.get('/check-follow/:followerId/:followingId', async (req, res) => {
  try {
    const { followerId, followingId } = req.params;

    const follow = await Follow.findOne({
      followerId,
      followingId
    });

    res.status(200).json({
      success: true,
      isFollowing: follow ? true : false
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

app.get('/follow-counts/:userId', async (req, res) => {
  try {
    const userId = req.params.userId;

    const followers = await Follow.countDocuments({
      followingId: userId
    });

    const following = await Follow.countDocuments({
      followerId: userId
    });

    res.status(200).json({
      success: true,
      followers,
      following
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Followers list
app.get('/followers/:userId', async (req, res) => {
  try {

    const followers = await Follow.find({
      followingId: req.params.userId
    }).populate('followerId', 'name username profileImage');

    const users = followers.map(item => item.followerId);

    res.json({
      success: true,
      data: users
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});


// Following list
app.get('/following/:userId', async (req, res) => {
  try {

    const following = await Follow.find({
      followerId: req.params.userId
    }).populate('followingId', 'name username profileImage');

    const users = following.map(item => item.followingId);

    res.json({
      success: true,
      data: users
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

app.post('/create-chat', async (req, res) => {

  try {

    const { buyerId, bookId } = req.body;

    if (!buyerId || !bookId) {
      return res.status(400).json({
        success: false,
        message: 'buyerId and bookId required'
      });
    }

    const book = await Book.findById(bookId);

    if (!book) {
      return res.status(404).json({
        success: false,
        message: 'Book not found'
      });
    }

   const sellerId = book.userId.toString();

if (buyerId === sellerId) {
  return res.status(400).json({
    success: false,
    message: 'You cannot chat with yourself'
  });
}

let chat = await Conversation.findOne({
  buyerId,
  sellerId,
  bookId
});

if (!chat) {
  chat = await Conversation.create({
    buyerId,
    sellerId,
    bookId
  });
} else {

  // Check karo current user deletedBy array mein hai ya nahi
  const isDeleted = chat.deletedBy.some(
    id => id.toString() === sellerId.toString()
  );

  // Agar deleted hai toh array se remove karo
  if (isDeleted) {
    chat.deletedBy = chat.deletedBy.filter(
      id => id.toString() !== sellerId.toString()
    );

    await chat.save();
  }
}

    res.status(200).json({
      success: true,
      data: chat
    });

  } catch (error) {

    console.log(error);

    res.status(500).json({
      success: false,
      message: error.message
    });

  }

});

app.get('/messages/:chatId', async (req, res) => {

  try {

    const messages = await Message.find({
      chatId: req.params.chatId
    })
      .populate('senderId', 'name username profileImage')
      .sort({ createdAt: 1 });

    res.json({
      success: true,
      data: messages
    });

  } catch (error) {

    res.status(500).json({
      success: false,
      message: error.message
    });

  }

});

app.get('/chats/:userId', async (req, res) => {
  try {
    const userId = req.params.userId;

    const chats = await Conversation.find({
      $or: [
        { buyerId: userId },
        { sellerId: userId }
      ],
      deletedBy: { $ne: userId }
    })
      .populate('buyerId', 'name username profileImage')
      .populate('sellerId', 'name username profileImage')
      .populate('bookId', 'title images price')
      .sort({ lastMessageAt: -1 });

    res.json({
      success: true,
      data: chats
    });

  } catch (error) {
    console.log(error);

    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});


app.put('/mark-chat-read/:chatId/:userId', async (req, res) => {
  try {
    const { chatId, userId } = req.params;

    const chat = await Conversation.findById(chatId);

    if (!chat) {
      return res.status(404).json({
        success: false,
        message: 'Chat not found'
      });
    }

    if (chat.buyerId.toString() === userId) {
      chat.buyerUnreadCount = 0;
    } 
    else if (chat.sellerId.toString() === userId) {
      chat.sellerUnreadCount = 0;
    } 
    else {
      return res.status(403).json({
        success: false,
        message: 'Not allowed'
      });
    }

    await chat.save();

    // Real-time update
    io.to(userId).emit('chat-updated');

    res.status(200).json({
      success: true,
      message: 'Messages marked as read'
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

app.delete('/delete-chat/:chatId/:userId', async (req, res) => {

  try {

    const { chatId, userId } = req.params;

    const chat = await Conversation.findById(chatId);

    if (!chat) {
      return res.status(404).json({
        success: false,
        message: 'Chat not found'
      });
    }

    // Check user is participant
    const isBuyer = chat.buyerId.toString() === userId;
    const isSeller = chat.sellerId.toString() === userId;

    if (!isBuyer && !isSeller) {
      return res.status(403).json({
        success: false,
        message: 'Not allowed'
      });
    }

    // Hide chat only for this user
    await Conversation.findByIdAndUpdate(chatId, {
      $addToSet: {
        deletedBy: userId
      }
    });

    res.status(200).json({
      success: true,
      message: 'Chat deleted successfully'
    });

  } catch (error) {

    console.log('Delete Chat Error:', error);

    res.status(500).json({
      success: false,
      message: 'Server error'
    });

  }

});


const onlineUsers = new Map();


io.on('connection', (socket) => {

  console.log('Socket Connected:', socket.id);


  // User apna personal room join karega
  socket.on('join-user', (userId) => {

  socket.userId = userId;
  socket.join(userId);

  if (!onlineUsers.has(userId)) {
    onlineUsers.set(userId, new Set());
  }

  onlineUsers.get(userId).add(socket.id);

  // Sab connected users ko online users list bhejo
  io.emit('online-users', Array.from(onlineUsers.keys()));

});


  // Chat room join
  socket.on('join-chat', (chatId) => {

    socket.join(chatId);

    console.log('Chat room joined:', chatId);

  });


  // Send message
 socket.on('send-message', async (data, callback) => {
  try {
    const { chatId, senderId, text } = data;

    if (!chatId || !senderId || !text?.trim()) {
      return callback?.({
        success: false,
        message: 'Required fields missing'
      });
    }

    const chat = await Conversation.findById(chatId);

    if (!chat) {
      return callback?.({
        success: false,
        message: 'Chat not found'
      });
    }

    const sender = String(senderId).trim();
    const buyer = chat.buyerId.toString();
    const seller = chat.sellerId.toString();


    if (sender !== buyer && sender !== seller) {
      return callback?.({
        success: false,
        message: 'Sender is not a participant'
      });
    }

    const newMessage = await Message.create({
      chatId,
      senderId: sender,
      text: text.trim()
    });


    chat.lastMessage = text.trim();
    chat.lastMessageAt = new Date();

    // Restore chat if sender previously deleted it
const isDeletedSeller = chat.deletedBy?.some(
  id => id.toString() === seller
);

if (isDeletedSeller) {
  chat.deletedBy = chat.deletedBy.filter(
    id => id.toString() !== seller
  );
}

const isDeletedBuyer = chat.deletedBy?.some(
  id => id.toString() === buyer
);

if (isDeletedBuyer) {
  chat.deletedBy = chat.deletedBy.filter(
    id => id.toString() !== buyer
  );
}

// Increment receiver's unread count
if (sender === buyer) {
  chat.sellerUnreadCount += 1;
} else {
  chat.buyerUnreadCount += 1;
}

await chat.save();

    const populatedMessage = await Message.findById(
      newMessage._id
    ).populate('senderId', 'name username profileImage');


// Send push notification to receiver

// Send push notification only if receiver is offline
try {

  // Identify receiver
  const receiverId = sender === buyer ? seller : buyer;

  // Check if receiver is online
  const userSockets = onlineUsers.get(String(receiverId));

  const isReceiverOnline = userSockets && userSockets.size > 0;

  if (!isReceiverOnline) {

    console.log('Receiver is OFFLINE. Sending push notification.');

    // Get receiver's saved FCM tokens
    const receiver = await User.findById(receiverId).select('fcmTokens');

    if (receiver?.fcmTokens?.length > 0) {

      const senderName =
        populatedMessage.senderId?.name ||
        populatedMessage.senderId?.username ||
        'New Message';

      const tokens = receiver.fcmTokens;

      const response = await messaging.sendEachForMulticast({
        tokens,

        notification: {
          title: senderName,
          body: text.trim(),
        },

        data: {
          type: 'chat',
          chatId: String(chatId),
          senderId: String(sender),
          receiverId: String(receiverId),
          senderName: String(senderName),
          message: String(text.trim()),
        },

        android: {
          priority: 'high',
        },
      });

      console.log(
        'Push Notifications:',
        response.successCount,
        'successful,',
        response.failureCount,
        'failed'
      );

      // Remove invalid FCM tokens
      const invalidTokens = [];

      response.responses.forEach((result, index) => {
        if (
          !result.success &&
          (
            result.error?.code === 'messaging/registration-token-not-registered' ||
            result.error?.code === 'messaging/invalid-registration-token'
          )
        ) {
          invalidTokens.push(tokens[index]);
        }
      });

      if (invalidTokens.length > 0) {
        await User.findByIdAndUpdate(receiverId, {
          $pull: {
            fcmTokens: { $in: invalidTokens },
          },
        });
      }

    } else {
      console.log('Receiver has no FCM tokens');
    }

  } else {

    console.log('Receiver is ONLINE. Push notification skipped.');

  }

} catch (notificationError) {
  console.log('Push Notification Error:', notificationError);
}



    io.to(chatId).emit('receive-message', populatedMessage);

    io.to(buyer).emit('chat-updated');
    io.to(seller).emit('chat-updated');

    callback?.({
      success: true,
      data: populatedMessage
    });

  } catch (error) {
    console.log('Send Message Error:', error);

    callback?.({
      success: false,
      message: error.message
    });
  }
});

  socket.on('disconnect', () => {

  if (socket.userId) {

    const userSockets = onlineUsers.get(socket.userId);

    if (userSockets) {

      userSockets.delete(socket.id);

      // Agar user ki koi socket connection baaki nahi hai
      if (userSockets.size === 0) {
        onlineUsers.delete(socket.userId);
      }

    }

    io.emit('online-users', Array.from(onlineUsers.keys()));

  }

});

});




const PORT = process.env.PORT || 3000;

server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
});