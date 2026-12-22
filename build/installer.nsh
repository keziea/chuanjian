; 川笺安装器自定义行为：
; 1) 自选安装位置后自动追加软件专属英文目录 chuanjian-editor。
; 2) 提供「设为默认文本编辑器」选择页：登记文本格式的打开方式，完成后打开 Windows 默认应用设置页确认。
; 目录名与 electron-builder 的 APP_FILENAME / package.json 的 name 保持一致，默认路径不会套两层。
!include "nsDialogs.nsh"

!define CHUANJIAN_INSTALL_SUBDIR "chuanjian-editor"
!define CHUANJIAN_APP_REG "Chuanjian"
!define CHUANJIAN_PROGID "Chuanjian.Editor"

; 向指定注册表根（HKCU / HKLM）登记川笺的文本文件能力与打开方式。
; Windows 10/11 只允许由用户在系统界面确认默认程序，这里登记后配合默认应用设置页使用。
!macro ChuanjianRegExt HIVE EXT
  WriteRegStr ${HIVE} "Software\Chuanjian\Capabilities\FileAssociations" "${EXT}" "${CHUANJIAN_PROGID}"
  WriteRegStr ${HIVE} "Software\Classes\${EXT}\OpenWithProgids" "${CHUANJIAN_PROGID}" ""
  WriteRegStr ${HIVE} "Software\Classes\Applications\川笺.exe\SupportedTypes" "${EXT}" ""
!macroend

!macro ChuanjianRegisterFileAssociations HIVE
  WriteRegStr ${HIVE} "Software\RegisteredApplications" "${CHUANJIAN_APP_REG}" "Software\Chuanjian\Capabilities"
  WriteRegStr ${HIVE} "Software\Chuanjian\Capabilities" "ApplicationName" "川笺"
  WriteRegStr ${HIVE} "Software\Chuanjian\Capabilities" "ApplicationDescription" "川笺 · 护眼、流畅的本地文本编辑器"
  WriteRegStr ${HIVE} "Software\Chuanjian\Capabilities" "ApplicationIcon" "$\"$INSTDIR\川笺.exe$\",0"

  WriteRegStr ${HIVE} "Software\Classes\${CHUANJIAN_PROGID}" "" "川笺 文本文档"
  WriteRegStr ${HIVE} "Software\Classes\${CHUANJIAN_PROGID}" "FriendlyTypeName" "川笺 文本文档"
  WriteRegStr ${HIVE} "Software\Classes\${CHUANJIAN_PROGID}\DefaultIcon" "" "$\"$INSTDIR\川笺.exe$\",0"
  WriteRegStr ${HIVE} "Software\Classes\${CHUANJIAN_PROGID}\shell\open\command" "" "$\"$INSTDIR\川笺.exe$\" $\"%1$\""

  WriteRegStr ${HIVE} "Software\Classes\Applications\川笺.exe" "ApplicationName" "川笺"
  WriteRegStr ${HIVE} "Software\Classes\Applications\川笺.exe" "FriendlyAppName" "川笺"
  WriteRegStr ${HIVE} "Software\Classes\Applications\川笺.exe\DefaultIcon" "" "$\"$INSTDIR\川笺.exe$\",0"
  WriteRegStr ${HIVE} "Software\Classes\Applications\川笺.exe\shell\open\command" "" "$\"$INSTDIR\川笺.exe$\" $\"%1$\""

  ; 常见文本 / 文档 / 配置 / 数据格式（共 16 种）；不碰 .bat/.cmd/.html 等可执行或浏览器类扩展。
  !insertmacro ChuanjianRegExt ${HIVE} ".txt"
  !insertmacro ChuanjianRegExt ${HIVE} ".text"
  !insertmacro ChuanjianRegExt ${HIVE} ".log"
  !insertmacro ChuanjianRegExt ${HIVE} ".md"
  !insertmacro ChuanjianRegExt ${HIVE} ".markdown"
  !insertmacro ChuanjianRegExt ${HIVE} ".json"
  !insertmacro ChuanjianRegExt ${HIVE} ".jsonc"
  !insertmacro ChuanjianRegExt ${HIVE} ".csv"
  !insertmacro ChuanjianRegExt ${HIVE} ".tsv"
  !insertmacro ChuanjianRegExt ${HIVE} ".xml"
  !insertmacro ChuanjianRegExt ${HIVE} ".ini"
  !insertmacro ChuanjianRegExt ${HIVE} ".cfg"
  !insertmacro ChuanjianRegExt ${HIVE} ".conf"
  !insertmacro ChuanjianRegExt ${HIVE} ".toml"
  !insertmacro ChuanjianRegExt ${HIVE} ".yaml"
  !insertmacro ChuanjianRegExt ${HIVE} ".yml"
!macroend

!macro ChuanjianUnregExt HIVE EXT
  DeleteRegValue ${HIVE} "Software\Classes\${EXT}\OpenWithProgids" "${CHUANJIAN_PROGID}"
!macroend

!macro ChuanjianUnregisterFileAssociations HIVE
  DeleteRegValue ${HIVE} "Software\RegisteredApplications" "${CHUANJIAN_APP_REG}"
  DeleteRegKey ${HIVE} "Software\Chuanjian"
  DeleteRegKey ${HIVE} "Software\Classes\${CHUANJIAN_PROGID}"
  DeleteRegKey ${HIVE} "Software\Classes\Applications\川笺.exe"
  !insertmacro ChuanjianUnregExt ${HIVE} ".txt"
  !insertmacro ChuanjianUnregExt ${HIVE} ".text"
  !insertmacro ChuanjianUnregExt ${HIVE} ".log"
  !insertmacro ChuanjianUnregExt ${HIVE} ".md"
  !insertmacro ChuanjianUnregExt ${HIVE} ".markdown"
  !insertmacro ChuanjianUnregExt ${HIVE} ".json"
  !insertmacro ChuanjianUnregExt ${HIVE} ".jsonc"
  !insertmacro ChuanjianUnregExt ${HIVE} ".csv"
  !insertmacro ChuanjianUnregExt ${HIVE} ".tsv"
  !insertmacro ChuanjianUnregExt ${HIVE} ".xml"
  !insertmacro ChuanjianUnregExt ${HIVE} ".ini"
  !insertmacro ChuanjianUnregExt ${HIVE} ".cfg"
  !insertmacro ChuanjianUnregExt ${HIVE} ".conf"
  !insertmacro ChuanjianUnregExt ${HIVE} ".toml"
  !insertmacro ChuanjianUnregExt ${HIVE} ".yaml"
  !insertmacro ChuanjianUnregExt ${HIVE} ".yml"
!macroend

; 安装完成后登记文件能力；如用户在默认程序页选择「设为默认」，退出向导时打开系统默认应用设置页。
; 文件打开方式与默认程序是当前用户维度，统一写入 HKCU，无需管理员权限也不会影响其它用户。
!macro customInstall
  !insertmacro ChuanjianRegisterFileAssociations HKCU
  StrCmp $ChuanjianSetDefault "1" 0 custom_install_done
    StrCpy $ChuanjianOpenDefaultSettings "1"
  custom_install_done:
!macroend

; 卸载时清理本软件登记的默认程序能力与打开方式（只删自己的 ProgID 值，不影响其它应用）。
!macro customUnInstall
  !insertmacro ChuanjianUnregisterFileAssociations HKCU
!macroend

!ifndef BUILD_UNINSTALLER

; 用自定义 nsDialogs 目录页替换 MUI 默认目录页，才能在选择后即时刷新输入框。
!ifdef allowToChangeInstallationDirectory
  !undef allowToChangeInstallationDirectory
!endif

Var /GLOBAL ChuanjianDirEdit
Var /GLOBAL ChuanjianDirBrowse
Var /GLOBAL ChuanjianDirUpdating
Var /GLOBAL ChuanjianAssocYes
Var /GLOBAL ChuanjianAssocNo
Var /GLOBAL ChuanjianAssocInited
Var /GLOBAL ChuanjianSetDefault
Var /GLOBAL ChuanjianOpenDefaultSettings

; 输入：栈顶为待规范化的目录；输出：栈顶为追加 chuanjian-editor 子目录后的目录。
; 内部使用 $0–$4，调用方需自行压栈保护。
Function ChuanjianEnsureSubdir
  Exch $0
  StrCmp $0 "" done

  ; 去掉末尾多余的 "\" 或 "/"（保留 "E:\"、"E:/" 这类盘符根目录）
  strip_loop:
    StrLen $1 $0
    StrCmp $1 3 check_suffix
    StrCmp $1 0 done
    StrCpy $2 $0 1 -1
    StrCmp $2 "\" strip_do
    StrCmp $2 "/" 0 check_suffix
  strip_do:
    StrCpy $0 $0 -1
    Goto strip_loop

  check_suffix:
    StrLen $1 $0
    StrLen $2 "${CHUANJIAN_INSTALL_SUBDIR}"
    IntOp $3 $2 + 1
    StrCpy $4 $0 $3 -$3
    StrCmp $4 "\${CHUANJIAN_INSTALL_SUBDIR}" done
    StrCmp $4 "/${CHUANJIAN_INSTALL_SUBDIR}" done

    StrCpy $2 $0 1 -1
    StrCmp $2 "\" append_direct
    StrCmp $2 "/" append_direct
    StrCpy $0 "$0\${CHUANJIAN_INSTALL_SUBDIR}"
    Goto done

  append_direct:
    StrCpy $0 "$0${CHUANJIAN_INSTALL_SUBDIR}"

  done:
  Exch $0
FunctionEnd

Function ChuanjianDirectoryCreate
  Push $0
  ; 自定义页运行在 MUI2 之后，此处按 MUI 页眉控件 ID 写入标题与副标题
  ; （include 时 MUI_HEADER_TEXT 宏尚未定义，不能直接调用该宏）。
  GetDlgItem $0 $HWNDPARENT 1037
  StrCmp $0 0 header_done
  SendMessage $0 0x000C 0 "STR:选择安装位置"
  GetDlgItem $0 $HWNDPARENT 1038
  SendMessage $0 0x000C 0 "STR:选择川笺要安装到的文件夹。"
  header_done:
  Pop $0

  nsDialogs::Create 1018
  Pop $0
  StrCmp $0 error 0 +2
    Abort

  ; 进入页面先规范化初始安装路径，让框内直接显示完整目标目录。
  Push $INSTDIR
  Call ChuanjianEnsureSubdir
  Pop $INSTDIR

  ${NSD_CreateGroupBox} 0 0 100% 132u "安装位置"
  Pop $0
  ${NSD_CreateLabel} 10u 17u 94% 34u "川笺将安装到下面的文件夹。可直接输入路径，也可点 [浏览...] 选择父目录，系统会自动在末尾追加 chuanjian-editor 子文件夹。"
  Pop $0
  ${NSD_CreateDirRequest} 10u 58u -76u 14u "$INSTDIR"
  Pop $ChuanjianDirEdit
  ${NSD_OnChange} $ChuanjianDirEdit ChuanjianDirectoryChanged
  ${NSD_CreateBrowseButton} -62u 57u 54u 16u "浏览..."
  Pop $ChuanjianDirBrowse
  ${NSD_OnClick} $ChuanjianDirBrowse ChuanjianDirectoryBrowse
  ${NSD_CreateLabel} 10u 82u 94% 40u "示例：选 E:\ 后自动变为 E:\chuanjian-editor$\r$\n　　　选 E:\Apps 后自动变为 E:\Apps\chuanjian-editor"
  Pop $0

  nsDialogs::Show
FunctionEnd

; 用户点击“浏览”：选完父目录后立即把追加了 chuanjian-editor 的完整路径显示在输入框。
; 浏览起点使用当前路径的父目录，避免目标目录尚未创建时选择框打不开。
Function ChuanjianDirectoryBrowse
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4

  ${NSD_GetText} $ChuanjianDirEdit $0

  StrLen $1 $0
  StrLen $2 "${CHUANJIAN_INSTALL_SUBDIR}"
  IntOp $3 $2 + 1
  IntCmp $1 $3 browse_suffix_ok browse_check_root browse_suffix_ok
  browse_suffix_ok:
  StrCpy $4 $0 $3 -$3
  StrCmp $4 "\${CHUANJIAN_INSTALL_SUBDIR}" browse_strip_suffix
  StrCmp $4 "/${CHUANJIAN_INSTALL_SUBDIR}" 0 browse_check_root
  browse_strip_suffix:
    StrLen $1 $0
    IntOp $1 $1 - $3
    StrCpy $0 $0 $1

  browse_check_root:
  ; 去掉子目录后若只剩盘符 "E:"，补成根目录 "E:\"。
  StrLen $1 $0
  StrCmp $1 2 0 browse_no_strip
  StrCpy $1 $0 1 1
  StrCmp $1 ":" 0 browse_no_strip
    StrCpy $0 "$0\"

  browse_no_strip:
  nsDialogs::SelectFolderDialog "选择父目录" "$0"
  Pop $1
  StrCmp $1 "error" browse_done
  StrCmp $1 "" browse_done

  Push $1
  Call ChuanjianEnsureSubdir
  Pop $1
  StrCmp $1 "" browse_done
  StrCpy $ChuanjianDirUpdating 1
  ${NSD_SetText} $ChuanjianDirEdit "$1"
  StrCpy $ChuanjianDirUpdating 0
  StrCpy $INSTDIR "$1"

  browse_done:
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; 用户手动输入时：只处理明确的盘符根目录（如 E:\ 或 E:/），避免打断正常逐字输入；
; 其它手动路径在点击下一步离开页面时统一规范化。
Function ChuanjianDirectoryChanged
  StrCmp $ChuanjianDirUpdating 1 changed_done
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  ${NSD_GetText} $ChuanjianDirEdit $0
  StrLen $1 $0
  StrCmp $1 3 0 changed_pop
  StrCpy $2 $0 1 -1
  StrCmp $2 "\" changed_root
  StrCmp $2 "/" 0 changed_pop
  changed_root:
  Push $0
  Call ChuanjianEnsureSubdir
  Pop $1
  StrCmp $0 $1 changed_pop
  StrCpy $ChuanjianDirUpdating 1
  ${NSD_SetText} $ChuanjianDirEdit "$1"
  StrCpy $ChuanjianDirUpdating 0
  changed_pop:
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
  changed_done:
FunctionEnd

Function ChuanjianDirectoryLeave
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4

  StrCmp $ChuanjianDirEdit 0 leave_done
  ${NSD_GetText} $ChuanjianDirEdit $0
  StrCmp $0 "" leave_use_instdir
  Push $0
  Call ChuanjianEnsureSubdir
  Pop $1
  StrCmp $1 "" leave_use_instdir
  StrCpy $INSTDIR "$1"
  Goto leave_done

  leave_use_instdir:
  StrCmp $INSTDIR "" leave_done
  Push $INSTDIR
  Call ChuanjianEnsureSubdir
  Pop $INSTDIR

  leave_done:
  StrCpy $ChuanjianDirEdit 0
  StrCpy $ChuanjianDirBrowse 0
  StrCpy $ChuanjianDirUpdating 0
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; 「默认文本编辑器」选择页：两个单选按钮，安装后自动打开系统默认应用设置页确认。
Function ChuanjianAssocCreate
  Push $0
  GetDlgItem $0 $HWNDPARENT 1037
  StrCmp $0 0 assoc_header_done
  SendMessage $0 0x000C 0 "STR:设为默认文本编辑器"
  GetDlgItem $0 $HWNDPARENT 1038
  SendMessage $0 0x000C 0 "STR:让 TXT、LOG、MD 等文本文件默认用川笺打开。"
  assoc_header_done:
  Pop $0

  nsDialogs::Create 1018
  Pop $0
  StrCmp $0 error 0 +2
    Abort

  ${NSD_CreateGroupBox} 0 0 100% 132u "默认文本编辑器"
  Pop $0
  ${NSD_CreateRadioButton} 10u 15u 94% 12u "设为默认文本编辑器（推荐）"
  Pop $ChuanjianAssocYes
  ${NSD_CreateLabel} 20u 28u 86% 34u "安装时登记 TXT / LOG / MD / JSON / CSV / XML / INI / YAML 等 16 种常见文本格式；以后双击文本文件即可优先用川笺打开。"
  Pop $0
  ${NSD_CreateRadioButton} 10u 63u 94% 12u "暂不设为默认（保持现有默认程序）"
  Pop $ChuanjianAssocNo
  ${NSD_CreateLabel} 20u 76u 86% 23u "保持现有默认程序不变；川笺仍会出现在右键「打开方式」里，之后可随时再设。"
  Pop $0
  ${NSD_CreateLabel} 10u 100u 94% 28u "提示：Windows 10/11 为防篡改，默认程序必须由你在系统界面确认一次。选择「设为默认」后，点「完成」会自动打开系统「默认应用」中的川笺页面。"
  Pop $0

  StrCmp $ChuanjianAssocInited "1" 0 assoc_init_yes
  StrCmp $ChuanjianSetDefault "0" 0 assoc_restore_yes
    ${NSD_SetState} $ChuanjianAssocYes 0
    ${NSD_SetState} $ChuanjianAssocNo 1
    Goto assoc_show
  assoc_restore_yes:
    ${NSD_SetState} $ChuanjianAssocYes 1
    ${NSD_SetState} $ChuanjianAssocNo 0
    Goto assoc_show
  assoc_init_yes:
    StrCpy $ChuanjianAssocInited "1"
    StrCpy $ChuanjianSetDefault "1"
    ${NSD_SetState} $ChuanjianAssocYes 1
    ${NSD_SetState} $ChuanjianAssocNo 0
  assoc_show:
  nsDialogs::Show
FunctionEnd

Function ChuanjianAssocLeave
  Push $0
  ${NSD_GetState} $ChuanjianAssocYes $0
  StrCmp $0 "1" 0 assoc_leave_no
    StrCpy $ChuanjianSetDefault "1"
    Goto assoc_leave_done
  assoc_leave_no:
    StrCpy $ChuanjianSetDefault "0"
  assoc_leave_done:
  StrCpy $ChuanjianAssocYes 0
  StrCpy $ChuanjianAssocNo 0
  Pop $0
FunctionEnd

; 向导关闭时（用户点「完成」）打开 Windows 默认应用里的川笺页面。
Function .onGUIEnd
  StrCmp $ChuanjianOpenDefaultSettings "1" 0 gui_end_done
  StrCpy $ChuanjianOpenDefaultSettings "0"
  Push $0
  StrCpy $0 "ms-settings:defaultapps?registeredAppUser=${CHUANJIAN_APP_REG}"
  ExecShell "open" "$0"
  Pop $0
  gui_end_done:
FunctionEnd

; 在静默安装或任何非页面路径下，安装开始前再兜底规范化一次 $INSTDIR。
Function instFilesPre
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  StrCmp $INSTDIR "" instfiles_done
  Push $INSTDIR
  Call ChuanjianEnsureSubdir
  Pop $INSTDIR
  instfiles_done:
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

!macro customPageAfterChangeDir
  Page custom ChuanjianDirectoryCreate ChuanjianDirectoryLeave
  Page custom ChuanjianAssocCreate ChuanjianAssocLeave
  !define MUI_PAGE_CUSTOMFUNCTION_PRE instFilesPre
!macroend

!endif