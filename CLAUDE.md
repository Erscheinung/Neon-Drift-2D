@AGENTS.md

## Original paintings

The full-size paintings behind `assets/city/` are kept outside both repos, in `../Neon-Drift-Art-Masters` (27 MB, one folder per asset). They are the only source for the art: do not delete or overwrite them. Change the paintings there, never the packed WebP files.

To rebuild (needs a Python environment with numpy, scipy and Pillow):

```bash
python3 tools/build-art.py ../Neon-Drift-Art-Masters assets/city            # everything
python3 tools/build-art.py ../Neon-Drift-Art-Masters assets/city trails     # one asset
```

- Paintings sit on a flat pure blue `#0000FF` background, which the script removes.
- After adding a new painting, save it in the masters folder under the same name as its job in the script.
- Folders `fore`, `logo`, `ribbon` and `parts` hold unused drafts. A full rebuild also writes some draft files; do not commit those.
- Look at the result in the running game before committing it.
