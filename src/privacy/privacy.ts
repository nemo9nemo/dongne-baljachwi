// 개인정보 처리방침 페이지 진입점. 앱과 같은 토큰·글꼴·화면 모드를 써서, 앱에서 넘어와도 다른 사이트처럼 보이지 않게 한다.
import '@fontsource/noto-sans-kr/400.css'
import '@fontsource/noto-sans-kr/700.css'
import '../styles/tokens.css'
import './privacy.css'
import { applyTheme, readTheme } from '../lib/theme'

applyTheme(readTheme())

// 앱 안의 층(iframe)에서 열리면 앱이 닫기 버튼과 안전 영역을 맡는다. 페이지의 '돌아가기'를 누르면 층 안에 앱이 하나 더 뜨므로 숨긴다.
if (window.top !== window.self) document.documentElement.classList.add('embedded')
