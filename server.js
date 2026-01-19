/**
 * Simple HTTPS server for local development
 * Web Bluetooth API requires HTTPS (except for localhost)
 */

const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8443;
const HTTP_PORT = 8080;

// Serve files with proper MIME types
const mimeTypes = {
    '.html': 'text/html',
    '.js': 'application/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
};

function serveFile(res, filePath) {
    const ext = path.extname(filePath).toLowerCase();
    const contentType = mimeTypes[ext] || 'application/octet-stream';

    fs.readFile(filePath, (err, content) => {
        if (err) {
            if (err.code === 'ENOENT') {
                res.writeHead(404, { 'Content-Type': 'text/html' });
                res.end('<h1>404 - File Not Found</h1>', 'utf-8');
            } else {
                res.writeHead(500);
                res.end(`Server Error: ${err.code}`, 'utf-8');
            }
        } else {
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(content, 'utf-8');
        }
    });
}

// Create HTTP server (redirects to HTTPS)
const httpServer = http.createServer((req, res) => {
    res.writeHead(301, { 'Location': `https://localhost:${PORT}${req.url}` });
    res.end();
});

// Create HTTPS server
// Note: For development, you'll need to generate self-signed certificates
// Run: openssl req -x509 -newkey rsa:4096 -keyout key.pem -out cert.pem -days 365 -nodes
let httpsOptions = {};
const keyPath = path.join(__dirname, 'key.pem');
const certPath = path.join(__dirname, 'cert.pem');

if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    httpsOptions = {
        key: fs.readFileSync(keyPath),
        cert: fs.readFileSync(certPath)
    };
    console.log('✓ Using SSL certificates');
} else {
    console.warn('⚠ SSL certificates not found. HTTPS server will not start.');
    console.warn('  Generate certificates with:');
    console.warn('  openssl req -x509 -newkey rsa:4096 -keyout key.pem -out cert.pem -days 365 -nodes');
}

const httpsServer = https.createServer(httpsOptions, (req, res) => {
    let filePath = '.' + req.url;
    if (filePath === './') {
        filePath = './index.html';
    }

    // Security headers for Web Bluetooth
    res.setHeader('Permissions-Policy', 'bluetooth=*');
    res.setHeader('Feature-Policy', 'bluetooth *');

    serveFile(res, filePath);
});

// Start servers
httpServer.listen(HTTP_PORT, () => {
    console.log(`HTTP server running at http://localhost:${HTTP_PORT}`);
    console.log(`(Redirects to HTTPS)`);
});

if (Object.keys(httpsOptions).length > 0) {
    httpsServer.listen(PORT, () => {
        console.log(`\n✓ HTTPS server running at https://localhost:${PORT}`);
        console.log(`✓ Open this URL in Chrome to use Web Bluetooth API\n`);
        console.log(`⚠ You may need to accept the self-signed certificate warning\n`);
    });
} else {
    console.log('\n⚠ HTTPS server not started (no certificates found)');
    console.log('  For Web Bluetooth, use: npm run serve (HTTP on localhost is allowed)\n');
}

