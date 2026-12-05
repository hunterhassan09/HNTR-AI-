"""Builds the single-file site (index.html) from src/. Run: python3 build.py"""
from pathlib import Path
s = Path(__file__).parent / 'src'
eng = (s/'engine.js').read_text().replace("if (typeof module !== 'undefined') module.exports = HNTR;", "")
mod = (s/'models.js').read_text().replace("if (typeof module!=='undefined') module.exports={DATA0,solveProduction,solveDistribution,solveInventory,clone};", "")
html = (s/'head.html').read_text() + (s/'body.html').read_text() + "<script>\n" + eng + "\n" + mod + "\n" + (s/'io.js').read_text() + "\n" + (s/'ui.js').read_text().rstrip().rstrip('}') + '\n' + (s/'assistant.js').read_text() + '\n' + (s/'account.js').read_text() + '\n' + (s/'i18n.js').read_text() + '\n}' + "\n</script>\n</body>\n</html>\n"
(Path(__file__).parent/'index.html').write_text(html)
print('index.html', len(html), 'bytes')
