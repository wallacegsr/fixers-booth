# Previews

Look at what an agent made next to what it says about it, and write what should be
different while you look. **Back** or Escape returns you to where you were. None of this
uses tokens.

- [Pictures](#pictures)
- [The running app](#the-running-app)
- [Show the running app](#show-the-running-app): how to set that up

![A picture an agent named, next to its answer](images/preview.jpg)

## Pictures

This works right away. When an agent names a screenshot, or a folder with screenshots, in
its answer, the name is a link that opens it here. Go through the others in that folder
with **Previous** and **Next** or the arrow keys, and click a picture for its real size.

When an agent looked at a picture itself, open that step in the activity to see it.

PNG, JPEG, GIF, WebP and SVG up to 10 MB are shown. The files are read in the OpenCode
container, so a picture that only Hermes has can't be opened.

## The running app

With the [setup below](#show-the-running-app), **Preview** on a job, and on a project under
**Projects**, shows the app of that project as it runs in the OpenCode container. Addresses
in an answer such as `http://localhost:5173/` or `/dev/?theme=dark` open there too.

- If it runs already, for example because an agent started it, you see it right away.
- If not, press one of the project's own scripts to start it, such as `npm run dev`. It
  goes on when you leave the page, for eight hours at most, until you press **Stop**. If it
  ends by itself, you see the last thing it said.
- Changes show up while you look, if the dev server does that.
- **Phone size** makes it narrow, and **New tab** opens it on its own.

You see one app at a time: opening another one also changes the tabs you still have open.
Service workers are left out, and nothing is kept in the browser's cache. The server of the
app gets only the cookies that it has set itself. If the page itself calls another port, such as
`http://localhost:3000`, that call goes to your own machine and fails. Let the dev server
pass those on, in Vite with `server.proxy`.

## Show the running app

An app that an agent wrote must not be able to press buttons in Fixer's Booth, so it gets
an address of its own. That takes three steps:

1. **Choose an address** on the same domain as `BOOTH_URL`, such as
   `https://preview.example.com` next to `https://booth.example.com`. On a shared domain
   such as `synology.me`, both have to be under your own name:
   `booth.yourname.synology.me` and `preview.yourname.synology.me`.
2. **Add it to the `booth` service** in your compose file, and update the stack:

   ```yaml
     booth:
       environment:
         BOOTH_PREVIEW_URL: https://preview.example.com
       ports:
         - "${BOOTH_BIND:-127.0.0.1}:8700:8700"
         - "${BOOTH_BIND:-127.0.0.1}:8701:8701"
   ```

3. **Point your reverse proxy** from that address to port 8701, the way it already leads to
   port 8700. Turn on WebSocket for it, or changes only show after **Reload**. On a Synology
   that is **Custom Header**, then **Create**, then **WebSocket**.

Without HTTPS, use the same server name with the other port, such as `http://localhost:8701`
next to `http://localhost:8700`.

The OpenCode container needs Node, and `OPENCODE_URL` has to lead to it over the Docker
network, by the name of its service. [Security](security.md#previews) has what such an app
can and can't do.
