const ja = {
  translation: {
    serial: {
      notSupported:
        'このブラウザーはシリアル通信に対応していないため、マウスとキーボードを使用できません。デスクトップ版の Chrome をご利用ください。',
      failed: 'シリアルポートに接続できませんでした。もう一度お試しください。'
    },
    camera: {
      tip: 'カメラの許可を待っています...',
      denied: 'カメラの使用が許可されていません',
      authorize:
        'リモートデスクトップにはカメラの許可が必要です。ブラウザーの設定でカメラの使用を許可してください。',
      failed: 'カメラに接続できませんでした。もう一度お試しください。'
    },
    modal: {
      title: 'USB デバイスを選択',
      selectVideo: 'ビデオ入力デバイスを選択してください',
      selectSerial: 'シリアルデバイスを選択'
    },
    menu: {
      serial: 'シリアル',
      keyboard: 'キーボード',
      mouse: 'マウス'
    },
    target: {
      os: '操作先 OS',
      layout: '操作先のキー配列',
      windows: 'Windows',
      linux: 'Linux',
      macos: 'macOS',
      us: 'US (ANSI)',
      jis: '日本語 (JIS)'
    },
    video: {
      resolution: '解像度',
      scale: '表示倍率',
      auto: '自動',
      rotation: '回転',
      customResolution: 'カスタム',
      device: 'デバイス',
      custom: {
        title: 'カスタム解像度',
        width: '幅',
        height: '高さ',
        confirm: 'OK',
        cancel: 'キャンセル'
      }
    },
    audio: {
      tip: 'ヒント',
      permission:
        'USB オーディオデバイスを接続するにはマイクへのアクセス許可が必要です。OS が USB 音声入力をマイクとして扱うため、この許可が必要になります。\n\nこの許可はデバイスの接続にのみ使用され、録音は行いません。',
      viewDoc: 'ドキュメントを見る',
      ok: 'OK'
    },
    keyboard: {
      paste: '貼り付け',
      virtualKeyboard: '仮想キーボード',
      shortcut: {
        title: 'ショートカット',
        custom: 'カスタム',
        defaults: '標準のショートカット（チェックを外すとメニューに表示しません）',
        capture: 'ここをクリックしてショートカットを記録',
        clear: 'クリア',
        save: '保存',
        captureTips: 'Windows キーなどのシステムキーを記録するには、全画面表示の許可が必要です。',
        enterFullScreen: '全画面表示を切り替えます。'
      },
      remap: {
        title: '⌘ キー変換（Mac）',
        off: 'オフ（⌘ を Win として送信）',
        on: 'オン（⌘ を Ctrl / Win に変換）',
        split: '指定キーだけ ⌘ → Ctrl、それ以外の ⌘ は Win（⌘ 単独 = Win）',
        ctrlKeys: 'Ctrl にするキー',
        ctrlKeysHint: '英字・数字を並べて入力（例: ACFVXZ）。オフにすると ⌘ はすべて Ctrl',
        inactiveMacTarget: '操作先が macOS のため無効です',
        nav: 'Mac 風ナビゲーションも変換（⌘←/→, ⌥←/→, ⌘⇧[ ]）',
        jis: '英数/かな → 無変換/変換（MS-IME で IME オフ/オンを割り当て済みの場合）',
        capsLock: 'Caps Lock の同期を補正',
        help: '送信できるショートカット',
        helpWindow: '通常ウィンドウで動作',
        helpFullscreen: '全画面時のみ動作',
        helpNever: 'その他（⌘Tab, ⌘Space, ⌘Q など）は「ショートカット」から送信してください',
        sideEffects:
          '振り分けオフ時は ⌘クリック = Ctrl+クリック、⌘+ホイール = Ctrl+ホイール（ズーム）。振り分けオン時、⌘ はキーと組み合わせたときだけ送信されます（⌘⇧S = Win+Shift+S など）',
        enterFullscreen: '全画面にする',
        keyTest: 'キーテスト',
        keyTestHint: 'テスト中はキーは送信されません',
        releaseAll: '全キーを離す',
        recordAsCtrl: '⌘ を Ctrl として記録',
        imeHint: 'ホスト側 IME が変換中です。入力ソースを英数に切り替えてください',
        keyTestEmpty: 'ホストのキーボードでキーを押してください…',
        keyupsUnderMeta: '⌘ 押下中に届いた keyup: {{n}} 回'
      }
    },
    mouse: {
      cursor: {
        title: 'カーソル',
        pointer: 'ポインター',
        grab: '手のひら',
        cell: 'セル',
        hide: '非表示'
      },
      mode: 'マウスモード',
      absolute: '絶対座標モード',
      relative: '相対座標モード',
      direction: 'ホイールの向き',
      scrollUp: '上にスクロール',
      scrollDown: '下にスクロール',
      speed: 'ホイール速度',
      fast: '速い',
      slow: '遅い',
      requestPointer:
        '相対座標モードです。デスクトップをクリックするとマウスポインターを取得します。',
      pointerLockFailed:
        'マウスポインターを取得できませんでした。もう一度画面をクリックしてください。',
      jiggler: {
        title: 'マウスジグラー',
        enable: '有効',
        disable: '無効'
      },
      scrollSensitivity: 'スクロール感度',
      pointerSpeed: 'ポインター速度',
      relativeOnly: '相対座標モードのみ'
    },
    settings: {
      language: '言語',
      document: 'ドキュメント',
      download: 'ダウンロード'
    },
    paste: {
      title: 'クリップボードを入力',
      settings: '貼り付けの設定',
      cancel: 'キャンセル',
      typeText: 'このテキストを入力',
      textPlaceholder: 'ここにテキストを貼り付け（⌘V）',
      speed: '速度',
      speedSafe: '安全',
      speedNormal: '標準',
      speedFast: '高速',
      newline: '改行',
      newlineEnter: 'Enter',
      newlineShiftEnter: 'Shift+Enter',
      unicodeMethod: '日本語など（ASCII 以外）',
      unicodeAuto: '自動（Windows: ブラウザー経由 / Linux: Ctrl+Shift+U）',
      unicodeBridge: 'ブラウザー経由',
      unicodeImeCode: 'IME コード入力（Windows・ウィンドウを開かない）',
      unicodeCtrlShiftU: 'Ctrl+Shift+U（Linux）',
      dictationBar: '音声入力バー',
      dictationPlaceholder:
        'ここをクリックして Mac の音声入力・日本語入力（Enter で送信、Esc でキーボードを操作先に戻す）',
      dictationAuto: '止まったら自動で送信',
      dictationSend: '送信（Enter）',
      dictationClose: 'バーを閉じる',
      dictationQueued: '送信待ち {{n}}',
      unicodeAltHex: 'Alt＋テンキー（Windows・ウィンドウを開かない・要設定）',
      altHexHint:
        '操作先の Windows で一度だけ設定が必要です: レジストリ HKEY_CURRENT_USER\\Control Panel\\Input Method に文字列値 EnableHexNumpad = 1 を作り、サインインし直します。未設定のまま使うと Alt＋英字がメニュー操作として働きます。操作先の NumLock はオンにしておいてください（オフだと、既定の Microsoft IME では何も入力されません）。',
      unicodeSkip: '入力しない（ASCII のみ）',
      bridgeHint:
        '操作先のブラウザーで一時ウィンドウを開き、URL として打ち込んだテキストをコピーして元の欄に貼り付けます。操作先のクリップボードは上書きされます。',
      imeCodeHint:
        'キーで打てない文字を、操作先の Microsoft IME（日本語）のコード入力で 1 文字ずつ打ちます（IME オン → 文字コード → F5 → Ctrl+M）。操作先の設定変更は不要で、選択中の入力欄にそのまま入ります。目安は 1 文字 0.25 秒です（「高速」を選んでも「標準」の速さで打ちます）。IME がローマ字入力（既定）であることが条件です（かな入力だと、すべて違う文字になります）。IME が使えない欄では数字と F5 がそのまま届くので使わないでください。確定した文字は操作先の IME の入力履歴（予測候補）に残ります。1 文字が全角の数字や英字のまま入るときは、操作先の処理が追いついていないので、速度を「安全」にしてください。測定したのは仮想マシンの Windows 11（Edge とメモ帳）だけなので、最初はメモ帳で試してください。',
      unicodeHint:
        'IBus / fcitx5 / GTK / Chromium の Ctrl+Shift+U で 1 文字ずつ入力します。Mozc は直接入力にしてください。',
      bridgeWindow: 'ブラウザー経由で開くウィンドウ',
      bridgeChromium: 'Chrome / Edge のシークレット（Ctrl+Shift+N）',
      bridgeFirefox: 'Firefox のプライベート（Ctrl+Shift+P）',
      bridgeNewWindow: '通常の新しいウィンドウ（Ctrl+N）',
      bridgeWindowHint:
        'Firefox では「Firefox のプライベート」を選んでください（Firefox の Ctrl+Shift+N は閉じたウィンドウを開き直します）。',
      imePreKey: '入力前に操作先の IME をオフにする',
      imeAuto: '自動（Windows は IME オフキー）',
      imeLang2: 'IME オフキー（LANG2）',
      imeNonConvert: '無変換（IME オフに割り当て済みの場合）',
      imeNone: '送らない',
      normalize: '記号を正規化（ASCII だけで入力できる場合）',
      stripTrailingNewline: '末尾の改行を入力しない',
      fixCapsLock: '操作先の Caps Lock がオンなら自動でオフにする',
      hotkey: 'ホスト側ホットキー',
      hotkeyNeedsRemap: '⌘ → Ctrl がオンのとき使えます',
      change: '変更',
      pressHotkey: '新しいキーの組み合わせを押してください（⌘/⌃/⌥ + キー）',
      progress: '{{done}} / {{total}} · 残り約{{eta}}秒',
      phaseWindow: 'ウィンドウを開いています',
      phaseProbe: '確認ページを開いています',
      phaseType: 'URL を入力しています',
      phaseVerify: '内容を確認しています',
      phaseCopy: 'コピーしています',
      phaseClose: 'ウィンドウを閉じています',
      phasePaste: '貼り付けています',
      doNotTouch: '完了まで操作しないでください',
      skipped: '入力できない{{count}}文字をスキップしました',
      skippedList: '入力できない文字: {{chars}}',
      nothingTypeable: '現在の設定で入力できる文字がありません',
      doneCompleted: '完了',
      doneCancelled: 'キャンセルしました',
      doneKey: '停止: ホストでキーが押されました',
      doneMouse: '停止: マウスがクリックされました',
      doneHidden: '停止: タブが非表示になりました',
      doneSerial: '停止: シリアル通信エラー',
      doneNoVideo: '停止: 映像を取得できませんでした',
      doneBusyScreen:
        '停止: 操作先の画面が動き続けているため開始できませんでした（スクロールや動画が止まってから実行してください）',
      doneNoWindow:
        '停止: 新しいウィンドウを確認できませんでした（操作先でブラウザーを前面にしてください）',
      doneProbeFailed:
        '停止: 確認ページが表示されませんでした（キー配列と IME を確認し、開いたウィンドウを閉じてください）',
      doneProbeRed:
        '停止: 確認ページが赤のままでした（操作先の Caps Lock がオンか、JavaScript が無効です）',
      doneLoadFailed:
        '停止: ページが表示されませんでした（開いたウィンドウを確認して閉じてください）',
      doneVerifyFailed:
        '停止: 内容が一致しませんでした（速度を「安全」にするか Caps Lock を確認してください）',
      doneCopyFailed: '停止: コピーを確認できませんでした（開いたウィンドウを閉じてください）',
      doneCloseFailed:
        '停止: 一時ウィンドウを閉じられませんでした（テキストは操作先のクリップボードにあります）',
      doneCapsLock: '停止: 操作先の Caps Lock をオフにできませんでした',
      confirmLarge: '{{count}}文字の入力には約{{seconds}}秒かかります。続行しますか？',
      bridgeIntroTitle: 'ブラウザー経由で入力します',
      bridgeIntro:
        'ASCII 以外の文字を含むため、操作先のブラウザーで一時的なウィンドウを開いて入力します（約{{seconds}}秒）。完了まで操作しないでください。操作先のクリップボードは上書きされます。この確認は初回だけ表示されます。',
      truncated: '{{max}}文字に切り詰めました',
      permDenied:
        'クリップボードへのアクセスがブロックされています。アドレスバーの鍵アイコンから許可するか、テキスト欄に貼り付けてください。',
      noFocus: 'ページをクリックしてからもう一度お試しください。',
      empty: 'クリップボードにテキストがありません。',
      notConnected: 'シリアルが接続されていません',
      noVideo: '映像が表示されていないため、ブラウザー経由の入力は使えません',
      liveNeedsMethod:
        'キーのない文字（日本語など）が届きましたが、今の設定では直接入力できません。貼り付けの設定で「日本語など（ASCII 以外）」を「IME コード入力」などに変えてください。',
      capsHint: '機器から状態を読めた場合、操作先の Caps Lock は入力前に自動でオフにします。',
      capsOffHint: '操作先で Caps Lock がオンの場合、英字の大小が反転します。'
    },
    debug: {
      hidLog: 'HID ログ',
      copy: 'コピー',
      clear: 'クリア'
    }
  }
};

export default ja;
