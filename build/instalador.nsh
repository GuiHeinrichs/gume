; Textos do assistente de instalação (em UTF-8 com BOM, para o NSIS ler os acentos).
!ifndef BUILD_UNINSTALLER
  !define MUI_FINISHPAGE_TITLE "O Gume está pronto"
  !define MUI_FINISHPAGE_TEXT "O Gume foi instalado. No primeiro uso ele pergunta onde guardar o seu trabalho (sugere uma pasta no disco D:, longe do C:).$\r$\n$\r$\nSe faltar ffmpeg, yt-dlp, Whisper ou Chrome, o app instala para você em Ajustes, Ferramentas."
!endif

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Bem-vindo ao Gume"
  !define MUI_WELCOMEPAGE_TEXT "O Gume acha os melhores momentos das lives, monta cortes verticais com gancho e legenda e organiza a publicação no TikTok.$\r$\n$\r$\nO instalador vai colocar o Gume na pasta que você escolher. Seus cortes e ajustes ficam fora dela, então atualizar ou reinstalar não apaga nada.$\r$\n$\r$\nClique em Próximo para continuar."
  !insertmacro MUI_PAGE_WELCOME
!macroend

; Pasta sugerida na instalação: com um disco D:, D:\Gume\app. O app instalado nessa pasta guarda o
; perfil (preferências e a chave cifrada da IA) em D:\Gume\perfil, fora da pasta que a desinstalação apaga.
; Se o Gume já foi instalado em outro lugar, a pasta escolhida da outra vez continua sendo a sugerida.
!macro preInit
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  StrCmp $0 "" 0 gume_fim
  IfFileExists "D:\*.*" 0 gume_fim
    SetRegView 64
    WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "D:\Gume\app"
    SetRegView 32
    WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "D:\Gume\app"
  gume_fim:
!macroend
