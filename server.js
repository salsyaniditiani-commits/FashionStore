require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const api = require('./src/routes/api');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/', api);

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`FashionStore berjalan di http://localhost:${port}`));
