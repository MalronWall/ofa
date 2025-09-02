const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');

const { APP_PORT, VIEWS_DIR, PUBLIC_DIR } = require('./config');
const { initSSH } = require('./services/sshService');
const fsRoutes = require('./routes/fsRoutes');
const routes = require('./routes/routes');
const { autoStartAll } = require('./services/projectService');
const { getAll } = require('./services/autostartStore');

initSSH();

const app = express();
app.set('view engine', 'ejs');
app.set('views', VIEWS_DIR);

app.use(cors());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());
app.use(express.static(PUBLIC_DIR));

app.use('/fs', fsRoutes);
app.use('/', routes);

autoStartAll(getAll());

app.listen(APP_PORT, () => {
  console.log(`OFA interface running on port ${APP_PORT}`);
});
