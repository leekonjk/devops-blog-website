<?xml version="1.0" encoding="UTF-8"?>
<!-- Makes /rss.xml readable when opened in a browser. Feed readers ignore this file. -->
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="html" version="1.0" encoding="UTF-8" indent="yes"/>
  <xsl:template match="/">
    <html lang="en">
      <head>
        <meta charset="utf-8"/>
        <meta name="viewport" content="width=device-width, initial-scale=1"/>
        <meta name="robots" content="noindex"/>
        <title><xsl:value-of select="/rss/channel/title"/> · RSS feed</title>
        <style>
          :root { color-scheme: dark; }
          * { box-sizing: border-box; }
          body { margin: 0; background: #131617; color: #ece9e2;
                 font: 16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; }
          main { max-width: 760px; margin: 0 auto; padding: 48px 20px 80px; }
          .mono { font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace; }
          .badge { display: inline-block; border: 2px solid #e0534d; color: #e0534d; border-radius: 6px;
                   padding: 2px 10px; font-size: 13px; font-weight: 700; letter-spacing: 1.5px; }
          h1 { font-size: 32px; line-height: 1.2; margin: 18px 0 8px; }
          .lead { color: #9c988f; margin: 0 0 20px; }
          .how { background: #1c2022; border: 1px solid rgba(255,255,255,.12); border-radius: 10px;
                 padding: 14px 16px; color: #9c988f; font-size: 15px; }
          .how code { background: #272c2f; color: #ece9e2; padding: 2px 6px; border-radius: 4px; }
          ul { list-style: none; padding: 0; margin: 32px 0 0; }
          li { border-top: 1px solid rgba(255,255,255,.08); padding: 18px 0; }
          li a { color: #ece9e2; font-size: 19px; font-weight: 650; text-decoration: none; }
          li a:hover { color: #e0534d; }
          .meta { color: #9c988f; font-size: 13px; margin-top: 2px; }
          .desc { color: #c9c5bc; margin: 6px 0 0; font-size: 15px; }
          .back { color: #e0534d; }
        </style>
      </head>
      <body>
        <main>
          <span class="badge mono">RSS FEED</span>
          <h1><xsl:value-of select="/rss/channel/title"/></h1>
          <p class="lead"><xsl:value-of select="/rss/channel/description"/></p>
          <p class="how">
            This is a web feed. Copy this page's address into a feed reader
            (Feedly, Inoreader, NetNewsWire…) to get new posts automatically.
            <a class="back" href="/">Back to the blog →</a>
          </p>
          <ul>
            <xsl:for-each select="/rss/channel/item">
              <li>
                <a href="{link}"><xsl:value-of select="title"/></a>
                <div class="meta mono">
                  <xsl:value-of select="substring(pubDate, 6, 11)"/>
                  <xsl:if test="category[1]"> · <xsl:value-of select="category[1]"/></xsl:if>
                </div>
                <p class="desc"><xsl:value-of select="description"/></p>
              </li>
            </xsl:for-each>
          </ul>
        </main>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
