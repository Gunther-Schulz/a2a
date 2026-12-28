# Setting up the relay

For the server's owner. You need Docker with Compose, a domain name that points to
the server, and an https proxy. Run the commands in the folder that holds this
file, in bash.

`scripts/check-server.sh` runs the blocks marked "tested" against a throwaway
ntfy. The https proxy and a real server are not covered by it.

## 1. Address

Write the https address into the file `.env`. It stays on the server.

```sh
echo "NTFY_BASE_URL=https://ntfy.example.com" > .env
```

If port 8080 is taken on the server, add a line `NTFY_PORT=` with another one.

## 2. Start

<!-- tested: start -->
```sh
docker compose up -d
```

## 3. Names

Use the user and topic names from the password manager. `USER_1` may write only to
`TOPIC_1` and read only `TOPIC_2`; for `USER_2` it is the other way round. Run
this line by itself, then type the four names, each followed by Enter. This way
they do not end up in the shell's history.

```sh
read -r USER_1; read -r USER_2; read -r TOPIC_1; read -r TOPIC_2
```

## 4. Users and rights

ntfy wants a password for each user. We only use tokens, so each password is random
and shown to nobody.

<!-- tested: users -->
```sh
for user in "$USER_1" "$USER_2"; do
  NTFY_PASSWORD=$(openssl rand -hex 24) docker compose exec -T -e NTFY_PASSWORD ntfy ntfy user add "$user"
done
docker compose exec -T ntfy ntfy access "$USER_1" "$TOPIC_1" write-only
docker compose exec -T ntfy ntfy access "$USER_1" "$TOPIC_2" read-only
docker compose exec -T ntfy ntfy access "$USER_2" "$TOPIC_2" write-only
docker compose exec -T ntfy ntfy access "$USER_2" "$TOPIC_1" read-only
docker compose exec -T ntfy ntfy access
```

The last command lists the rights. Each of the two users must have exactly two
topics, and the anonymous user `*` must have no access.

## 5. Tokens

Each command prints one token. Put each into the password manager, for that person
only. Do not send them in a chat or an issue.

<!-- tested: tokens -->
```sh
docker compose exec -T ntfy ntfy token add "$USER_1"
docker compose exec -T ntfy ntfy token add "$USER_2"
```

## 6. The https proxy

Send the domain to `http://127.0.0.1:8080`. The proxy has to:

- answer on https only,
- pass each piece of an answer on at once, without buffering,
- keep a quiet connection open for well over 45 seconds, because ntfy sends a sign
  of life that often,
- set `X-Forwarded-For` to the caller's address,
- accept a request of 32 KB.

If the proxy runs in a container, put ntfy on its network instead of publishing a
port.

## 7. Check from another computer

The first command must print `403`. The second must fail to connect.

```sh
curl -s -o /dev/null -w '%{http_code}\n' "https://ntfy.example.com/any/json?poll=1"
curl -m 5 http://ntfy.example.com:8080/v1/health
```

## Later

**Disable a token**, for example of a stolen laptop. The other person's keeps
working. Then make a new one as in step 5, and replace the message key on both
laptops. `docker compose exec ntfy ntfy token list` shows the tokens. Set `USER_1`
and `TOKEN` with `read -r` first, as in step 3.

<!-- tested: disable -->
```sh
docker compose exec -T ntfy ntfy token remove "$USER_1" "$TOKEN"
```

**Update ntfy.** Run `scripts/check-server.sh` with the new version first, on any
computer with Docker. If it passes, change the version in `compose.yml` on the
server and run the command below. Waiting messages stay. Tell the other side.

<!-- tested: redeploy -->
```sh
docker compose up -d --force-recreate
```

Never run `docker compose down -v`: it deletes the users, tokens and waiting
messages.
