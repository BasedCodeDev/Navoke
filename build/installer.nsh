!macro customUnInstall
  File /oname=$PLUGINSDIR\navoke-uninstall-agent-setup.ps1 "${BUILD_RESOURCES_DIR}\uninstall-agent-setup.ps1"
  nsExec::ExecToLog 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\navoke-uninstall-agent-setup.ps1"'
!macroend

; The updater runs a private copy under this exact name. Extract the same
; embedded x64 payload without uninstalling, elevating or changing shortcuts.
!macro preInit
  !ifndef BUILD_UNINSTALLER
    ${If} $EXEFILE == "navoke-stage.exe"
      SetErrorLevel 1
      IfFileExists "$EXEDIR\new" stageFailed
      InitPluginsDir
      SetOutPath "$EXEDIR\new"
      SetCompress off
      File /oname=$PLUGINSDIR\update.7z "${APP_64}"
      !ifdef COMPRESS
        SetCompress "${COMPRESS}"
      !endif
      ClearErrors
      Nsis7z::Extract "$PLUGINSDIR\update.7z"
      IfErrors stageFailed
      File "/oname=${UNINSTALL_FILENAME}" "${UNINSTALLER_OUT_FILE}"
      IfErrors stageFailed
      !insertmacro navokeMarker
      SetErrorLevel 0
      stageFailed:
      Quit
    ${EndIf}
  !endif
!macroend

!macro navokeMarker
  FileOpen $0 "$OUTDIR\.navoke-install" w
  FileWrite $0 "${UNINSTALL_REGISTRY_KEY}"
  FileClose $0
!macroend

!macro customInstall
  ${If} $installMode != "all"
    SetOutPath "$INSTDIR"
    !insertmacro navokeMarker
  ${EndIf}
!macroend
