<?php 
require_once($_SERVER["DOCUMENT_ROOT"]."/controllo/comp/admin2.php");
$admin = chkAdmin(1);
?>
<!doctype html>
<html><!-- InstanceBegin template="/Templates/controlloGen3bs4.dwt" codeOutsideHTMLIsLocked="false" -->
<head runat="server">
<meta name="viewport" content="width=1024">
<link rel="stylesheet" href="https://stackpath.bootstrapcdn.com/bootstrap/4.1.3/css/bootstrap.min.css" integrity="sha384-MCw98/SFnGE8fJT3GXwEOngsV7Zt27NXFoaoApmYm81iuXoPkFOJwJ8ERdknLPMO" crossorigin="anonymous">
<link href="/css/editV3bs4.css" rel="stylesheet" type="text/css">
<link href="/ajax/jquery-ui-1.11.1/jquery-ui.min.css" rel="stylesheet" type="text/css">
<link rel="stylesheet" href="https://use.fontawesome.com/releases/v5.3.1/css/all.css" integrity="sha384-mzrmE5qonljUremFsqc01SB46JvROS7bZs3IO2EmfFsd15uHvIt+Y8vEf7N7fWAU" crossorigin="anonymous">
<!-- InstanceBeginEditable name="doctitle" -->
<style type="text/css">
.menu a:hover{background-color:transparent}
#columns .menu >ul >li:hover{background-color:#F0F0F0}
#columns .menu h3{padding:12px 0 0;clear:both}
#columns .menu >ul >li{width:200px;font:400 13px/18px Arial,Helvetica,sans-serif;float:left;padding:4px 0;text-align:center;box-shadow:1px 1px 0 #DDD;border:1px solid #F5F5F5;border-right:0 none;border-bottom:0 none;margin-right:2px}
#columns .menu >ul:after{content:"";clear:both}
#columns .menu >ul{margin-bottom:10px}
#logout{margin-top:24px}
#ctl00_box0{display:none}
.scadenze td.passato{background-color:#F5F5F5;color:#666}
</style>
<title>Controllo - menu generale</title>
<!-- InstanceEndEditable -->
<script src="//code.jquery.com/jquery-1.11.0.min.js" type="text/javascript"></script>
<script src="//code.jquery.com/ui/1.11.1/jquery-ui.min.js" type="text/javascript"></script>
<script src="/ajax/jquery-ui-1.11.1/jquery.ui.datepicker-it.js" type="text/javascript"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/popper.js/1.14.3/umd/popper.min.js" integrity="sha384-ZMP7rVo3mIykV+2+9J3UJ46jBk0WLaUAdn689aCwoqbBJiSnjAK/l8WvCWPIPm49" crossorigin="anonymous"></script>
<script src="https://stackpath.bootstrapcdn.com/bootstrap/4.1.3/js/bootstrap.min.js" integrity="sha384-ChfqqxuZUCnJSK3+MXmPNIyE6ZbWh2IMqE241rYiqJxyMiZ6OW/JmZQ5stwEULTy" crossorigin="anonymous"></script>
<!-- InstanceBeginEditable name="head" -->
<!-- InstanceEndEditable -->
<meta charset="UTF-8"></head>
<body>
<div id="box"><!-- InstanceBeginEditable name="Testo" -->
<!--?php include_once $_SERVER['DOCUMENT_ROOT']."/controllo/comp/top.php" ?-->
<h1>menus generale</h1>
<p>Utente: <strong><!--?php echo $admin["uID"]?--></strong></p>
<div id="columns" class="clearfix"></div>
<!--?php include_once $_SERVER['DOCUMENT_ROOT']."/controllo/comp/scadenze.php" ?-->
<ul id="logout"><li><a href="http://localhost:56526/logout" target="_top" style="text-decoration:none">logout</a> - <a href="http://localhost:56526/controllo/cambiapassword" target="_top" style="text-decoration:none">cambia password</a></li></ul>
<!--?php require_once $_SERVER['DOCUMENT_ROOT']."/controllo/comp/menudyn.php" ?-->
<!-- InstanceEndEditable --> 
</div>
</body>
<!-- InstanceEnd --></html>
