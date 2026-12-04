; Voxlin: extra installer page "Create a desktop shortcut?"
; (directory choice and licence pages are the standard electron-builder pages)
; NOTE: everything that only the installer needs is guarded with BUILD_UNINSTALLER,
; otherwise the uninstaller pass reports "unreferenced function/variable" warnings,
; and electron-builder treats NSIS warnings as errors.
!ifndef BUILD_UNINSTALLER

!include "nsDialogs.nsh"
!include "LogicLib.nsh"
Var VX_ScCheck
Var VX_ScState
Var VX_Dlg

!macro customInit
  StrCpy $VX_ScState 1
!macroend

; The page functions are defined here (not in customHeader) because the MUI2 macros
; (MUI_HEADER_TEXT) are only available once the assisted-installer pages are being declared.
!macro customPageAfterChangeDir
  Function VX_ShortcutPage
    ${If} ${Silent}
      Abort
    ${EndIf}
    ${Switch} $LANGUAGE
      ${Case} 1049
        StrCpy $1 "Дополнительные задачи"
        StrCpy $2 "Создать ярлык на рабочем столе"
        ${Break}
      ${Case} 1045
        StrCpy $1 "Dodatkowe zadania"
        StrCpy $2 "Utwórz skrót na pulpicie"
        ${Break}
      ${Case} 1058
        StrCpy $1 "Додаткові завдання"
        StrCpy $2 "Створити ярлик на робочому столі"
        ${Break}
      ${Default}
        StrCpy $1 "Additional tasks"
        StrCpy $2 "Create a desktop shortcut"
    ${EndSwitch}
    !insertmacro MUI_HEADER_TEXT "Voxlin" "$1"
    nsDialogs::Create 1018
    Pop $0
    StrCpy $VX_Dlg $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ${NSD_CreateCheckbox} 0 10u 100% 12u "$2"
    Pop $0
    StrCpy $VX_ScCheck $0
    ${NSD_SetState} $0 $VX_ScState
    nsDialogs::Show
  FunctionEnd
  Function VX_ShortcutPageLeave
    ${NSD_GetState} $VX_ScCheck $VX_ScState
  FunctionEnd
  Page custom VX_ShortcutPage VX_ShortcutPageLeave
!macroend

!macro customInstall
  ${If} $VX_ScState == 1
    CreateShortCut "$DESKTOP\${SHORTCUT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
  ${EndIf}
!macroend

!endif

!macro customUnInstall
  ${ifNot} ${isUpdated}
    Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
  ${endIf}
!macroend
