**About:**  
An app to visual compare your voice in real-time with other voice (recorded)

**Notes:**

1. It should be in html and js, so no backend only runs on the Browser.  
2. It should use html 5 bootstrap 5.3 (cdn)  
3. It should not use any js framework, only pure js classes.

**Screens:**

| `┌──────────────────────────────────┐   │┌────────────┐      ┌──────────┐  │   ││ Her Voice    │      │Yours Voice │  |  ││ Spectrogram  │      │Spectrogram │  |  ││   Upload     │      │  Mic       │  │   ││              │      │  (allow)   │  │   │└────────────┘      └──────────┘  │   │┌───────────────────────────────┐ │   ││                                     │ │   ││   <-5 [Start/Pause] +5>             │ │   │└───────────────────────────────┘ │   └──────────────────────────────────┘` |
| :---- |
|  |

**Controllers (User calling function):**  
HerController  
\-\>upload()  
\-\>remove()

YouController  
\-\>allowMic()

TaskBarController  
\-\>back()  
\-\>forward()  
\-\>start()  
\-\>pause()

**Views (Templates/HTML code):**  
HerView  
YouView  
TaskBarView

**Models (actual codes):**  
VoiceCompareModel  
\-\>checkPermission()  
\-\>askPermission()  
\-\>renderHer()  
\-\>renderYou()  
