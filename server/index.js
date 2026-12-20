const { openDatabase } = require('./db');
const { createApp } = require('./app');

const PORT = 3001;
// Loopback only by default: the API has no authentication.
const HOST = process.env.CCMOT_HOST || '127.0.0.1';
const ALLOWED_ORIGINS = (process.env.CCMOT_ALLOWED_ORIGINS
    || 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173')
    .split(',').map(origin => origin.trim()).filter(Boolean);

const db = openDatabase();
console.log('Database path:', db.name);

// Express calls this on a failed listen too, passing the error.
createApp(db, { allowedOrigins: ALLOWED_ORIGINS }).listen(PORT, HOST, (error) => {
    if (error) {
        console.error(`Server failed to start: ${error.message}`);
        db.close();
        process.exitCode = 1;
        return;
    }
    console.log(`API server is running on http://${HOST}:${PORT} (API only, no web UI)`);
});

// Closing the database on the way out leaves no journal file behind.
const shutdown = () => {
    try {
        db.close();
    } finally {
        process.exit(0);
    }
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
