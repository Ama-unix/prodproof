import { createServer } from 'node:http';

const token = process.env.API_TOKEN;

createServer((req, res) => {
  if (req.url === '/healthz') {
    res.end('ok');
    return;
  }
  res.statusCode = token ? 200 : 503;
  res.end();
}).listen(3000);
