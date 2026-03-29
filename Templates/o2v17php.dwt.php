<?php
$lblSezione = "Iscrizione e Moduli";
$lblNomePagina = "/albo/";
?>
<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="viewport" content="width=device-width, initial-scale=1">
<!-- TemplateBeginEditable name="pre-head" -->
<!-- TemplateEndEditable -->
<link rel='stylesheet' href='https://o2.architettiroma.it/ajax/bootstrap/3.3.6g/css/bootstrap.min.css' type='text/css' media='all' >
<?php include $_SERVER['DOCUMENT_ROOT'] . "/public/inc/oarm2/head-stylesheet.html" ?>
<!-- TemplateBeginEditable name="doctitle" -->
<title>Albo degli Architetti Pianificatori Paesaggisti e Conservatori di Roma e provincia</title>
<!-- TemplateEndEditable -->
<?php include $_SERVER['DOCUMENT_ROOT'] . "/public/inc/oarm2/head-script.html" ?>
<script type='text/javascript' src='https://o2.architettiroma.it/ajax/bootstrap/3.3.6g/js/bootstrap.min.js'></script>
<!-- TemplateBeginEditable name="head" -->
<?php //include $_SERVER['DOCUMENT_ROOT'] . "/_analytics.html" ?>
<!-- TemplateEndEditable -->
</head>
<body>
<div id="fb-root"></div>
<script>(function(d, s, id) {
var js, fjs = d.getElementsByTagName(s)[0];
if (d.getElementById(id)) return;
js = d.createElement(s); js.id = id;
js.src = "//connect.facebook.net/it_IT/sdk.js#xfbml=1&version=v2.8&appId=1073999006001536";
fjs.parentNode.insertBefore(js, fjs);
}(document, 'script', 'facebook-jssdk'));</script>
<?php include $_SERVER['DOCUMENT_ROOT'] . "/public/inc/oarm2/navigation.html" ?>
<section class="top">
<div class="top__wrapper">
<img src="https://ordine.architettiroma.it/wp-content/themes/ordinearchitetti-wp/assets/img/topsingle.png">
<div class="container"><div><span style="font-size: 36px;"><?php echo $lblSezione ?></span></div></div>
</div>
</section>
<div class="container">
<div class="row">
<div class="col-md-3">
<!-- TemplateBeginEditable name="laterale" -->
<?php include $_SERVER['DOCUMENT_ROOT'] . "/public/inc/oarm2/sidebar_iscrizioni.html" ?>
<!-- TemplateEndEditable -->
</div>
<div class="col-md-9">
<section class="article">
<div class="article__breadcrumbs">
<p id="breadcrumbs">
<span xmlns:v="http://rdf.data-vocabulary.org/#">
<span typeof="v:Breadcrumb"><a href="https://ordine.architettiroma.it" rel="v:url" property="v:title">Home</a></span> / 
<!-- TemplateBeginEditable name="percorso" -->
<span typeof="v:Breadcrumb"><span class="breadcrumb_last" property="v:title">titolo</span></span>
<!-- TemplateEndEditable -->
</span>
</p>
</div>
<article>
<header>
<!-- TemplateBeginEditable name="titolo" -->
<h1 class="article__title">Modulistica dell'Ordine degli Architetti P.P.C. di Roma e provincia</h1>
<!-- TemplateEndEditable -->
</header>
<div class="article__body">
<!-- TemplateBeginEditable name="testo" -->
contenuto
<!-- TemplateEndEditable -->
</div>
</article> <!-- End of article related content -->
</section> <!-- End of .article section -->
</div> <!-- End of .col-md-9 -->
</div> <!-- End of .row -->
</div> <!-- End of .container -->
<!-- TemplateBeginEditable name="out" -->
<!-- TemplateEndEditable -->
</body></html>