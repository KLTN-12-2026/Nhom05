HALMBOOK DEMO SCRIPTS

Run these commands from D:\KLTN\KLTN-PushGit:

Backend (sets its working directory to HalmBookBE):
  .\HalmBookBE\demo.ps1

Start the public backend tunnel after the backend is running:
  .\HalmBookBE\scripts\Start-HalmTunnel.ps1

Stop the tunnel:
  .\HalmBookBE\scripts\Stop-HalmTunnel.ps1

Check paths without starting/stopping processes or changing API settings:
  .\HalmBookBE\scripts\Start-HalmTunnel.ps1 -CheckConfiguration
  .\HalmBookBE\scripts\Stop-HalmTunnel.ps1 -CheckConfiguration

Tunnel state and logs are kept in HalmBookBE/.local-demo and ignored by Git.
The start script updates HalmBookFE/.env.local and HalmBookApp/.env.local.

Local PDF/EPUB, images and audio are kept in HalmBookBE/uploads.
For a manual java -jar launch, change the working directory to HalmBookBE first.
Gradle bootRun and demo.ps1 run from the backend project directory.
The former root uploads junction and nested HalmBookBE/HalmBookBE directory
were removed only after preserving/checking their data during reorganization.
