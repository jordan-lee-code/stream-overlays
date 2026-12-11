; The Windows installer. It installs for one person, into their own folders, so that it asks for no administrator and the app
; can go on updating itself. Built with: ISCC /DVersion=1.2.3 /DStaged=C:\path\to\staged stream-machine.iss

#ifndef Version
  #error Give the version with /DVersion=
#endif
#ifndef Staged
  #error Give the staged folder with /DStaged=
#endif

[Setup]
AppId={{7B1C6C1E-3B0B-4C57-9A55-5D7A0F0E6D21}
AppName=Stream Machine
AppVersion={#Version}
AppPublisher=Jordan Lee
AppPublisherURL=https://ko-fi.com/journeyingjordan
DefaultDirName={localappdata}\Programs\Stream Machine
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputBaseFilename=stream-machine-{#Version}-setup
SetupIconFile={#Staged}\icon.ico
UninstallDisplayIcon={app}\icon.ico
LicenseFile={#Staged}\LICENSE
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes

[Tasks]
Name: "desktopicon"; Description: "Put a shortcut on the desktop"; Flags: unchecked

[Files]
Source: "{#Staged}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\Stream Machine"; Filename: "{app}\python\pythonw.exe"; Parameters: "-X utf8 ""{app}\launcher.py"""; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"
Name: "{userdesktop}\Stream Machine"; Filename: "{app}\python\pythonw.exe"; Parameters: "-X utf8 ""{app}\launcher.py"""; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\python\pythonw.exe"; Parameters: "-X utf8 ""{app}\launcher.py"""; WorkingDir: "{app}"; Description: "Open Stream Machine"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; What you set up, in the data folder, is left where it is. The shortcut that starts the app with the computer goes.
Type: files; Name: "{userstartup}\Stream Machine.lnk"
Type: filesandordirs; Name: "{app}\python"
