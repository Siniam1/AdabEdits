AdabEdits FFmpeg & FFprobe Binary Directory
==========================================

Place standalone FFmpeg & FFprobe binaries here when packaging AdabEdits for offline distribution:

  Windows (Premiere Pro 25 x64):
    bin/win32/ffmpeg.exe
    bin/win32/ffprobe.exe

  macOS:
    bin/darwin/ffmpeg
    bin/darwin/ffprobe

Resolution order used by AdabEdits Format Converter:
  1. Bundled extension binaries under <extensionRoot>/bin/<platform>/ or <extensionRoot>/bin/
  2. Installed AdabEdits FFmpeg tools under %APPDATA%/AdabEdits/ffmpeg/bin/
  3. Installed Stem Separator engine FFmpeg under ThirdPartyApps/ffmpeg/bin/
  4. System PATH (ffmpeg / ffprobe)

If binaries are not pre-bundled in this folder, users can install them in one click from the Format Converter panel or Stem Separator installer.

See ../THIRD_PARTY_LICENSES.txt for FFmpeg LGPL/GPL licensing and source distribution notices.
