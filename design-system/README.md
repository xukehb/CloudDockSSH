# CloudDock design decisions

The design started with [UI/UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) at revision `10228aa` using `developer tool desktop dashboard dark` and `devops monitoring dashboard`. Both suggested slate surfaces, a green action color, and a technical type hierarchy. Their landing-page layout did not fit a desktop SSH client: CloudDock uses a persistent connection rail with a stacked terminal and file workspace. Solid panels replace glass to keep dense content legible and avoid unnecessary GPU work. System and monospace fonts are local; no font requests leave the app.

UX searches: `dragging movements` and `keyboard focus visible`. Keep file-picker upload alongside drag-and-drop, use visible focus rings (including dialogs), text labels for each connection state, and reduce motion on request. Decorative icons are local SVG.
