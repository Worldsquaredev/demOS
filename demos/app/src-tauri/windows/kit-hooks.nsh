; Share-kit hooks (M7a, ADR 027) — wired via bundle.windows.nsis.installerHooks.
; The installer copies itself into the install dir and adopts an adjacent
; demOS APK / signed manifest. desktop/kit.cjs then serves a copied file only
; if its SHA-256 + size match a manifest that verifies against a trusted key.
!macro NSIS_HOOK_POSTINSTALL
  CreateDirectory "$INSTDIR\kit-adopt"
  CopyFiles /SILENT "$EXEPATH" "$INSTDIR\kit-adopt\demos-windows-setup.exe"
  IfFileExists "$EXEDIR\demos*.apk" 0 +2
    CopyFiles /SILENT "$EXEDIR\demos*.apk" "$INSTDIR\kit-adopt"
  IfFileExists "$EXEDIR\demos-manifest.json" 0 +2
    CopyFiles /SILENT "$EXEDIR\demos-manifest.json" "$INSTDIR\kit-adopt"
  CreateShortcut "$DESKTOP\demOS.lnk" "$INSTDIR\demos-desktop.exe" "" "$INSTDIR\demos-desktop.exe" 0
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  RMDir /r "$INSTDIR\kit-adopt"
  Delete "$DESKTOP\demOS.lnk"
!macroend
