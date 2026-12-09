# 変な言葉メーカー

[ブラウザで遊ぶ](https://mouseos.github.io/kichigai-llm/)

一言送るか、空欄のままランダム生成。やりとりは画面に残ります。モデルには毎回その一言だけを渡します。各返答の青い鳥から、そのやりとりをTwitterで共有できます。

kichigai-0.0045B は4,479,380パラメータの4バイトパッチ拡散モデルです。ブラウザでWasm SIMDを使って推論します。モデル選択欄にF32・F16・INT8・INT4・INT2のフルネームを表示します。既定は `kichigai-0.0045B-INT8` で、選択した重みを読み込み時にFP32へ展開します。入力と生成はブラウザ内で処理されます。

tok/sは、実際に表示した出力をLLM-jp-3-1.8B Instruct3の語彙で再計数し、入力処理を含む時間で割った値です。語彙・スコアは配布元のトークナイザーからバイナリに変換しています。 [LLM-jpモデルカード](https://huggingface.co/llm-jp/llm-jp-3-1.8b-instruct3) · [Apache 2.0ライセンス](model/token-count.LICENSE)

Twitterの青い鳥アイコンはSimple Icons 9.21.0から取得しました。 [アイコンの出典](https://cdn.jsdelivr.net/npm/simple-icons@9.21.0/icons/twitter.svg)

ローカルで起動するには `python3 -m http.server` を実行し、表示されたアドレスを開きます。
