# Nginx & SSL Setup Guide (`api.drrajeevclinic.com`)

Config file: `deploy/nginx/api.drrajeevclinic.com.conf`

## Highlights
- Forces HTTP (80) → HTTPS (443) redirect.
- Preserves raw request body (`proxy_request_buffering off`) for Razorpay & WhatsApp webhook HMAC signature verification.
- Supports WebSocket / Socket.IO upgrade headers on `/socket.io/`.
- `client_max_body_size 30m` aligned with backend upload limits.
- Blocks `/api-docs` and dotfiles in production.

## Commands
```bash
sudo cp deploy/nginx/api.drrajeevclinic.com.conf /etc/nginx/sites-available/
sudo ln -sf /etc/nginx/sites-available/api.drrajeevclinic.com.conf /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d api.drrajeevclinic.com
sudo certbot renew --dry-run
```
